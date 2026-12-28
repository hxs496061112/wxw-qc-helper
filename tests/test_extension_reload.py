"""Runs only against an isolated Chromium profile; no business website requests."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import uuid
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]

def main():
    with tempfile.TemporaryDirectory(prefix='wxw-browser-test-') as folder:
        temp=Path(folder)
        ext=temp/'extension'
        shutil.copytree(ROOT/'extension',ext)
        # Do not invoke a real installed updater while checking a test profile.
        background=ext/'background.js'
        background.write_text(background.read_text(encoding='utf-8').replace('com.wxw.qc.updater','com.wxw.qc.missing_test_'+uuid.uuid4().hex),encoding='utf-8')
        manifest=json.loads((ext/'manifest.json').read_text(encoding='utf-8'))
        digest=hashlib.sha256(base64.b64decode(manifest['key'])).hexdigest()[:32]
        extension_id=''.join(chr(ord('a')+int(c,16)) for c in digest)
        with sync_playwright() as p:
            context=p.chromium.launch_persistent_context(str(temp/'profile'),channel='chromium',headless=True,ignore_default_args=['--disable-extensions'],args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
            try:
                page=context.new_page()
                page.set_default_timeout(3000)
                page.set_default_navigation_timeout(3000)
                # Match the developer-mode install required in INSTALL.txt.
                page.goto('chrome://extensions/')
                page.locator('#devMode').click()
                url=f'chrome-extension://{extension_id}/popup.html'
                page.goto(url)
                print('Loaded installed popup.',flush=True)
                assert manifest['version'] in page.locator('#version').inner_text()
                page.locator('#status').filter(has_text='未能连接').wait_for()
                page.evaluate("""() => {
                    window.samePage = true;
                    window.updates = [];
                    chrome.storage.onChanged.addListener((changes, area) => {
                        if (area === 'local' && changes.updateStatus) {
                            window.updates.push(changes.updateStatus.newValue.status);
                        }
                    });
                }""")
                page.locator('#apply').click()
                page.wait_for_function("updates[0] === 'checking' && updates.at(-1) === 'error'")
                page.locator("#apply:enabled").wait_for()
                assert page.evaluate("window.samePage") and '未能连接' in page.locator('#status').inner_text()
                print('PASS: manual check keeps the popup open and reports native host connection failure.')
            finally:context.close()

if __name__=='__main__':main()
