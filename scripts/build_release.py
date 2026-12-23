from pathlib import Path
import base64
import hashlib
import json
import os
import re
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
DIST=ROOT/'dist'
POWERSHELL=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'

# Public packages must never inherit logs, local backups or other untracked files.
RUNTIME_FILES = (
    'extension/background.js',
    'extension/content.js',
    'extension/layout.css',
    'extension/manifest.json',
    'extension/popup.css',
    'extension/popup.html',
    'extension/popup.js',
    'extension/sku-image-source.js',
    'manager/Launch.ps1',
    'manager/NativeHost.cmd',
    'manager/NativeHost.ps1',
    'manager/Setup.ps1',
    'manager/WxwQcUpdater.ps1',
    'manager/trusted-key.xml',
)
PAYLOAD = ('latest.json', 'latest.sig', 'wxw-qc-update.zip')

def der(tag,data):
    n=len(data)
    length=bytes([n]) if n<128 else (bytes([0x80+(n.bit_length()+7)//8])+n.to_bytes((n.bit_length()+7)//8,'big'))
    return bytes([tag])+length+data

def public_key(xml):
    root = ET.fromstring(xml)
    if root.tag != 'RSAKeyValue' or [child.tag for child in root] != ['Modulus', 'Exponent']:
        raise ValueError('trusted-key.xml must contain only the public RSA key')
    def integer(name):
        value=base64.b64decode(root.findtext(name)).lstrip(b'\0') or b'\0'
        return der(2,(b'\0' if value[0]&128 else b'')+value)
    rsa=der(0x30,integer('Modulus')+integer('Exponent'))
    spki=der(0x30,bytes.fromhex('300d06092a864886f70d0101010500')+der(3,b'\0'+rsa))
    return base64.b64encode(spki).decode()

def read_source(name):
    path = ROOT / name
    if not path.is_file() or path.resolve() != path:
        raise ValueError(f'Missing or redirected package input: {name}')
    data = path.read_bytes()
    if not data:
        raise ValueError(f'Empty package input: {name}')
    if name.endswith('.ps1') or name == 'INSTALL.txt':
        # Windows PowerShell 5.1 needs a BOM. Normalize the copy, never the source.
        return data.decode('utf-8-sig').encode('utf-8-sig')
    return data


def validate_version(files, instructions):
    manifest = json.loads(files['extension/manifest.json'])
    version = manifest['version']
    if manifest['manifest_version'] != 3 or not re.fullmatch(r'[0-9]+(?:\.[0-9]+){2,3}', version):
        raise ValueError('Invalid extension manifest version')
    if any(str(int(part)) != part or int(part) > 65535 for part in version.split('.')):
        raise ValueError('Invalid extension version component')
    if f"host.dataset.version='{version}'" not in files['extension/content.js'].decode('utf-8'):
        raise ValueError('The scan page version differs from the manifest')
    if f'v{version}' not in instructions.decode('utf-8-sig').splitlines()[0].split():
        raise ValueError('The installer instructions differ from the manifest version')
    key = public_key(files['manager/trusted-key.xml'])
    if manifest['key'] != key:
        raise ValueError('Extension key does not match trusted-key.xml')
    digest = hashlib.sha256(base64.b64decode(key)).hexdigest()[:32]
    extension_id = ''.join(chr(ord('a') + int(char, 16)) for char in digest)
    if f'chrome-extension://{extension_id}/' not in files['manager/WxwQcUpdater.ps1'].decode('utf-8-sig'):
        raise ValueError('Extension ID does not match the native host registration')
    return version


def sign_and_verify(stage, files):
    powershell = [str(POWERSHELL), '-NoProfile', '-ExecutionPolicy', 'Bypass']
    subprocess.run([*powershell, '-File', str(ROOT / 'scripts/Sign-Release.ps1'),
                    '-ManifestPath', str(stage / 'latest.json'),
                    '-SignaturePath', str(stage / 'latest.sig')], check=True)
    # Check with the same verifier and public key the recipient will receive.
    for name in ('manager/WxwQcUpdater.ps1', 'manager/trusted-key.xml'):
        (stage / Path(name).name).write_bytes(files[name])
    verify = r"""
        $ErrorActionPreference = 'Stop'
        . .\WxwQcUpdater.ps1 -LibraryOnly -NoUI
        $json = [IO.File]::ReadAllBytes((Join-Path $PWD 'latest.json'))
        $sig = [IO.File]::ReadAllBytes((Join-Path $PWD 'latest.sig'))
        [void](Verify-Release $json $sig)
    """
    subprocess.run([*powershell, '-Command', verify], cwd=stage, check=True)


def build(stage, files, instructions, version):
    archive=stage/'wxw-qc-update.zip'
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as z:
        for name,content in files.items():z.writestr(name,content)
    release={'schema':1,'product':'wxw-qc-helper','version':version,
             'url':f'https://github.com/hxs496061112/wxw-qc-helper/releases/download/v{version}/wxw-qc-update.zip',
             'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),
             'files':{name:hashlib.sha256(data).hexdigest() for name,data in files.items()}}
    (stage/'latest.json').write_text(json.dumps(release,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    sign_and_verify(stage, files)
    launcher='@echo off\r\nsetlocal DisableDelayedExpansion\r\nchcp 65001 >nul\r\ntitle Wxw QC Installer\r\necho Installing Wxw QC Helper...\r\n"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0manager\\Setup.ps1"\r\nset "WXW_SETUP_EXIT=%ERRORLEVEL%"\r\necho.\r\necho Installer exit code: %WXW_SETUP_EXIT%\r\necho Please read the result above. Press any key to close this window.\r\npause >nul\r\nexit /b %WXW_SETUP_EXIT%\r\n'
    diagnostic = '\r\n'.join([
        '@echo off', 'setlocal DisableDelayedExpansion', 'chcp 65001 >nul',
        'title Wxw QC Update Check',
        r'"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0manager\WxwQcUpdater.ps1" -Mode Diagnose -NoUI',
        'set "WXW_CHECK_EXIT=%ERRORLEVEL%"', 'echo.',
        'echo Press any key to close this window.', 'pause >nul', 'exit /b %WXW_CHECK_EXIT%', ''
    ])
    outer=stage/'wxw-qc-installer.zip'
    with zipfile.ZipFile(outer,'w',zipfile.ZIP_DEFLATED) as z:
        prefix=f'旺销王助手在线更新版_v{version}/'
        z.writestr(prefix+'安装或升级.cmd',launcher.encode('ascii'))
        z.writestr(prefix+'检查更新原因.cmd',diagnostic.encode('ascii'))
        z.writestr(prefix+'使用说明.txt', instructions)
        for name, content in files.items():
            if name.startswith('manager/'):
                z.writestr(prefix + name, content)
        for name in PAYLOAD:
            z.writestr(prefix+'payload/'+name,(stage/name).read_bytes())
    for path in (archive,outer):
        with zipfile.ZipFile(path) as z:
            if z.testzip() is not None:
                raise ValueError(f'Invalid release archive: {path.name}')


def main():
    files = {name: read_source(name) for name in RUNTIME_FILES}
    instructions = read_source('INSTALL.txt')
    version = validate_version(files, instructions)
    DIST.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=DIST) as folder:
        stage = Path(folder)
        build(stage, files, instructions, version)
        for name in (*PAYLOAD, 'wxw-qc-installer.zip'):
            (stage / name).replace(DIST / name)
    archive = DIST / 'wxw-qc-update.zip'
    outer = DIST / 'wxw-qc-installer.zip'
    print(json.dumps({'version':version,'runtime_files':len(files),'update_bytes':archive.stat().st_size,'installer_bytes':outer.stat().st_size},ensure_ascii=False))

if __name__=='__main__':main()
