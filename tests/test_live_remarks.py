"""Only the current order's complete table match may survive an idle refresh."""
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from test_viewport_layout import workspace_fixture

ROOT = Path(__file__).resolve().parents[1]


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page()
        html = workspace_fixture(2, notes=True, history_rows=300)
        image = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>'

        def serve(route):
            if route.request.url.endswith('.svg'):
                route.fulfill(content_type='image/svg+xml', body=image)
            else:
                route.fulfill(content_type='text/html', body=html)

        page.route('**/*', serve)
        page.goto('https://v3.wxwerp.com/order/startjob?taskId=synthetic')
        page.evaluate("""() => {
            document.querySelectorAll('tbody tr').forEach((row, i) => {
                if (i) row.cells[0].textContent = 'DEMO-HISTORY-' + i;
            });
            const query = Element.prototype.querySelectorAll;
            window.reads = 0;
            Element.prototype.querySelectorAll = function(selector) {
                if (selector.includes('tbody tr')) window.reads++;
                return query.call(this, selector);
            };
        }""")
        page.add_style_tag(content=(ROOT / 'extension/layout.css').read_text(encoding='utf-8'))
        page.add_script_tag(content=(ROOT / 'extension/content.js').read_text(encoding='utf-8'))
        panel = page.locator('#wxw-qc-live')
        notes = panel.locator('.remark-text')
        note = page.locator('tbody tr').first.locator('.col_2 .vxe-cell')
        expect(notes).to_have_count(2)
        expect(panel.locator('img.photo')).to_have_count(2)
        page.evaluate("window.firstPhoto=document.querySelector('#wxw-qc-live').shadowRoot.querySelector('img.photo')")
        initial = page.evaluate('reads')
        assert initial > 0
        page.wait_for_timeout(1200)
        assert page.evaluate('reads') == initial

        # Text nodes, whole cells, column mappings, conflicting duplicates and
        # replacement tables can all change without changing the current order.
        note.evaluate("e => e.firstChild.data = '新备注'")
        expect(notes.first).to_have_text('新备注')
        note.evaluate("e => e.textContent = '修改后'")
        expect(notes.first).to_have_text('修改后')
        cell = page.locator('tbody tr').first.locator('td').nth(2)
        cell.evaluate("e => e.className = 'col_99'")
        expect(notes).to_have_count(0)
        cell.evaluate("e => e.className = 'col_2'")
        expect(notes.first).to_have_text('修改后')
        page.evaluate("""() => {
            const row = document.querySelector('tbody tr');
            const copy = row.cloneNode(true);
            copy.cells[2].textContent = '冲突';
            row.after(copy);
        }""")
        expect(notes).to_have_count(0)
        page.locator('tbody tr').nth(1).evaluate("e => e.remove()")
        expect(notes.first).to_have_text('修改后')
        page.locator('.listview').evaluate("""e => {
            const next = e.cloneNode(true);
            next.querySelector('tbody .col_2 .vxe-cell').textContent = '换表';
            e.replaceWith(next);
        }""")
        expect(notes.first).to_have_text('换表')

        # The website's independent banner and tracking number are rechecked.
        page.locator('.center-body').evaluate("""e => e.insertAdjacentHTML(
            'beforebegin', '<div class="tips">下一单</div>')""")
        expect(notes).to_have_count(0)
        page.locator('.tips').evaluate("e => e.style.display = 'none'")
        expect(notes.first).to_have_text('换表')
        tracking = page.locator('.shop').nth(2)
        tracking.evaluate("e => e.textContent = 'TRACK-NEXT'")
        expect(notes).to_have_count(0)
        tracking.evaluate("e => e.textContent = 'TRACK-DEMO'")
        expect(notes.first).to_have_text('换表')
        assert panel.locator('img.photo').first.evaluate('e => e === firstPhoto')

        # A split shipment must cover both platform orders, including when
        # the second row arrives a little later than the first.
        page.locator('tbody tr').first.evaluate("e => e.cells[0].textContent = 'DEMO-ORDER-0'")
        expect(notes).to_have_count(0)
        page.locator('tbody tr').nth(1).evaluate("""e => {
            e.cells[0].textContent = 'DEMO-ORDER-1';
            e.cells[2].textContent = '第二条';
        }""")
        expect(notes.first).to_have_text('换表 第二条')
        page.locator('.shop .PRIMARY').evaluate("e => e.textContent = 'DEMO-ORDER-1'")
        expect(notes.first).to_have_text('第二条')

        # With only a name on the scan input, the button must wait for the same
        # tracking match as Enter when success arrives before the product data.
        page.locator('#scanInput').evaluate("e => {e.name = 'scanInput'; e.removeAttribute('id')}")
        page.locator('input[name="scanInput"]').fill('TRACK-NEXT')
        page.locator('#scanButton').click()
        page.locator('#counter').evaluate("e => e.textContent = '累计扫描 6 次, 成功 6 次, 失败 0 次'")
        expect(panel.locator('.empty')).to_contain_text('等待当前扫描码对应的订单')
        expect(panel.locator('.photo,.remark-text')).to_have_count(0)
        tracking.evaluate("e => e.textContent = 'TRACK-NEXT'")
        expect(panel.locator('.photo')).to_have_count(2)
        expect(notes).to_have_count(0)
        browser.close()
        print('PASS: idle table reuse, late edits, conflict, replacement, banners and scan isolation.')


if __name__ == '__main__':
    main()
