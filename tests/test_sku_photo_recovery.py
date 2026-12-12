"""Exercise the installed isolated content script and page-world SKU component."""
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil
from playwright.sync_api import expect, sync_playwright
from test_viewport_layout import workspace_fixture

ROOT = Path(__file__).resolve().parents[1]
fixture = workspace_fixture(1, notes=True)
svg = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/>'
with TemporaryDirectory() as tmp, sync_playwright() as p:
    ext = Path(tmp) / 'ext'
    shutil.copytree(ROOT / 'extension', ext)
    # The browser smoke test must never call the user's native updater.
    (ext / 'background.js').write_text('// isolated browser test', encoding='utf-8')
    browser = p.chromium.launch_persistent_context(str(Path(tmp)/'profile'), channel='chromium',
        headless=True, args=[f'--disable-extensions-except={ext}',f'--load-extension={ext}'])
    try:
        page = browser.new_page()
        requests = []
        def serve(route):
            url = route.request.url
            if url.endswith('retry.svg'):
                requests.append(url)
                if len(requests) == 1:
                    route.abort()
                    return
            if url.endswith('.svg'):
                route.fulfill(content_type='image/svg+xml', body=svg)
            else:
                route.fulfill(content_type='text/html', body=fixture)
        page.route('**/*', serve)
        page.goto('https://v3.wxwerp.com/order/startjob')
        host = page.locator('#wxw-qc-live')
        expect(host.locator('img.photo')).to_be_visible()
        page.locator('.select-image').evaluate("""slot=>{
          slot.innerHTML='<div class="el-image"><i class="el-image__error"></i></div>';
          slot.firstChild.__vue__={$props:{src:''}};
        }""")
        expect(host.locator('.failed-image')).to_be_visible()
        expect(host.locator('.size')).to_have_text('39码')
        expect(host.locator('.remark-box')).to_have_count(2)
        page.locator('.select-image .el-image').evaluate("el=>el.__vue__.$props.src='https://example.test/retry.svg'")
        expect(host.locator('img.photo')).to_have_attribute('src','https://example.test/retry.svg')
        assert len(requests) == 2
        page.locator('.select-image .el-image').evaluate("el=>el.__vue__.$props.src='https://example.test/broken.svg'")
        page.route('**/broken.svg', lambda r:r.abort())
        retry = host.get_by_role('button',name='重新加载这张图')
        expect(retry).to_be_visible(timeout=13000)
        page.unroute('**/broken.svg')
        retry.click()
        expect(host.locator('img.photo')).to_have_attribute('src','https://example.test/broken.svg')
        expect(page.locator('#scanInput')).to_be_focused()
        # Switch order before a queued retry fires. A terminal error from the old
        # card must not replace the next order's photo or retry its URL.
        stale = []
        def fail_old(route):
            stale.append(True)
            route.abort()
        page.route('**/old.svg',fail_old)
        widget=page.locator('.select-image .el-image')
        widget.evaluate("el=>el.__vue__.$props.src='https://example.test/old.svg'")
        expect(host.locator('.failed-image')).to_contain_text('正在重新加载')
        page.evaluate("""()=>{document.querySelector('.shop .PRIMARY').textContent='DEMO-NEXT';
         document.querySelector('.select-image .el-image').__vue__.$props.src='https://example.test/new.svg';}""")
        expect(host.locator('img.photo')).to_have_attribute('src','https://example.test/new.svg')
        page.wait_for_timeout(900)
        assert len(stale)==1
        # Some site templates identify the scan input only by name.
        page.locator('#scanInput').evaluate("e => {e.name = 'scanInput'; e.removeAttribute('id')}")
        page.route('**/retry-name.svg', lambda r:r.abort())
        widget.evaluate("el=>el.__vue__.$props.src='https://example.test/retry-name.svg'")
        expect(retry).to_be_visible(timeout=13000)
        page.unroute('**/retry-name.svg')
        retry.click()
        expect(host.locator('img.photo')).to_have_attribute('src','https://example.test/retry-name.svg')
        expect(page.locator('input[name="scanInput"]')).to_be_focused()
        print('Missing image, SKU-only recovery, notes, bounded retries, manual retry and order switch passed.')
    finally:
        browser.close()
