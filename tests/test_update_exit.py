"""Exercise the Windows PowerShell 5.1 process and native-messaging boundary offline."""
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
MANAGER = ROOT / 'manager'
PS = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
OLD_MANIFEST = b'{"version":"0.8.5"}'
REQUEST = b'{"action":"update"}'


class UpdateExitTests(unittest.TestCase):
    def setUp(self):
        profile = tempfile.TemporaryDirectory(prefix='wxw-exit-')
        self.addCleanup(profile.cleanup)
        self.env = dict(os.environ, LOCALAPPDATA=profile.name)
        self.install = Path(profile.name) / 'WxwQcHelper'
        manager = self.install / 'manager'
        manager.mkdir(parents=True)
        shutil.copyfile(MANAGER / 'trusted-key.xml', manager / 'trusted-key.xml')
        self.runner = manager / 'WxwQcUpdater.ps1'
        self.manifest = self.install / 'extension/manifest.json'
        self.manifest.parent.mkdir()
        self.manifest.write_bytes(OLD_MANIFEST)

    def install_entrypoints(self, version):
        # Online upgrades keep the launch scripts from the initial installation.
        for name in ('Launch.ps1', 'NativeHost.ps1'):
            if version == 'current':
                data = (MANAGER / name).read_bytes()
            else:
                data = subprocess.check_output(
                    ['git', 'show', f'{version}:manager/{name}'], cwd=ROOT
                )
            (self.install / name).write_bytes(data)

    def run_script(self, name, *args, message=b''):
        return subprocess.run(
            [str(PS), '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
             str(self.install / name), *args],
            cwd=self.install, env=self.env, input=message, capture_output=True, timeout=45,
        )

    def check_failure(self, marker, expected_stage):
        (self.install / '.wxw-qc-install').write_text(marker, encoding='ascii')
        source = (MANAGER / self.runner.name).read_text(encoding='utf-8-sig')
        # Only the temporary copy intercepts the network call. The probe shows
        # whether each process actually reached the simulated failure.
        call = '$response=$request.GetResponse()'
        self.assertEqual(source.count(call), 1)
        stub = """[IO.File]::AppendAllText((Join-Path $PSScriptRoot 'probe'), 'x')
        throw [Net.WebException]::new('SYNTHETIC_GETRESPONSE_ERROR')"""
        self.runner.write_text(source.replace(call, stub), encoding='utf-8-sig')

        for version in ('v0.8.5', 'current'):
            with self.subTest(entrypoints=version):
                self.install_entrypoints(version)
                probe = self.runner.with_name('probe')
                should_download = expected_stage == 'feed'
                probe.write_bytes(b'')
                launch = self.run_script('Launch.ps1', '-Mode', 'Update', '-NoUI')
                self.assertEqual(bool(probe.read_bytes()), should_download)
                probe.write_bytes(b'')
                frame = struct.pack('<I', len(REQUEST)) + REQUEST
                host = self.run_script('NativeHost.ps1', message=frame)
                self.assertEqual(host.returncode, 0, host.stderr)
                self.assertEqual(bool(probe.read_bytes()), should_download)
                self.assertEqual(self.manifest.read_bytes(), OLD_MANIFEST)
                length, = struct.unpack('<I', host.stdout[:4])
                body = host.stdout[4:]
                self.assertEqual(length, len(body))
                result = json.loads(body)
                self.assertNotIn('SYNTHETIC_GETRESPONSE_ERROR', str(result))
                self.assertNotIn('安装标记不匹配', str(result))
                self.assertNotIn(self.install.parent.name, str(result))
                self.assertNotEqual(launch.returncode, 0, result)
                self.assertIs(result['ok'], False, result)
                self.assertNotIn('version', result)
                if version == 'current':
                    self.assertEqual(result, {'ok': False, 'code': expected_stage})

    def test_invalid_install_marker(self):
        self.check_failure('invalid-marker', 'init')

    def test_failed_download(self):
        self.check_failure('wxw-qc-helper-v1', 'feed')

    def test_current_launcher_propagates_inner_exit(self):
        self.install_entrypoints('current')
        self.runner.write_text('param($Mode, [switch]$NoUI)\nexit 1\n', encoding='utf-8-sig')
        launch = self.run_script('Launch.ps1', '-Mode', 'Update', '-NoUI')
        self.assertEqual(launch.returncode, 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
