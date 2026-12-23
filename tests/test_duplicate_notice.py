"""Repeat the current shipment without shifting cards or showing a different order."""
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
from test_viewport_layout import workspace_fixture as fixture

ROOT=Path(__file__).resolve().parents[1]
MESSAGE='这单重复了，重复扫描了。'

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    page=browser.new_page(viewport={'width':1536,'height':1000})
    page.set_default_timeout(5000)
    svg='<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420"><rect width="420" height="420" fill="#dae7e0"/><path d="M40 240 L130 110 L220 220 L350 240 Q390 250 380 290 L50 290 Z" fill="#fff" stroke="#344c5d" stroke-width="8"/><text x="135" y="350" font-size="28">TEST SKU</text></svg>'
    page.route('**/*',lambda r:r.fulfill(content_type='image/svg+xml',body=svg) if r.request.url.endswith('.svg') else r.fulfill(content_type='text/html',body=html))
    panel=page.locator('#wxw-qc-live')
    errors=[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    def start(count=2,notes=True,width=1536,height=840):
        global html
        html=fixture(count,notes).replace('DEMO-ORDER-','G2026010100000000000000')
        page.set_viewport_size({'width':width,'height':height})
        page.goto('https://v3.wxwerp.com/order/startjob?taskId=synthetic')
        page.add_style_tag(content=(ROOT/'extension/layout.css').read_text(encoding='utf-8'))
        page.add_script_tag(content=(ROOT/'extension/content.js').read_text(encoding='utf-8'))
        expect(panel.locator('img.photo')).to_have_count(count)
        panel.evaluate("""host=>{
            const elements=[...host.shadowRoot.querySelectorAll('.item,img.photo,.remark-box,.size,.name,.quantity b'),
                            document.querySelector('.listview'),document.querySelector('#scanInput')];
            window.previous=elements.map(el=>[el,JSON.stringify(el.getBoundingClientRect()),el.textContent]);
        }""")
    def verify():
        notice=panel.locator('.side-notice.duplicate')
        expect(notice).to_be_visible()
        expect(notice).to_have_attribute('aria-label',MESSAGE)
        assert notice.locator('span').all_text_contents()==['这单重复了','重复扫描了']
        assert panel.evaluate("""host=>{
            const s=host.shadowRoot;
            const badges=[...s.querySelectorAll('.duplicate span')].map(el=>el.getBoundingClientRect());
            const first=s.querySelector('.order-total small').getBoundingClientRect();
            const last=s.querySelector('.order-total b').getBoundingClientRect();
            const items=[...s.querySelectorAll('.photo,.remark-box,.size,.name,.quantity b')];
            const clear=el=>{const r=el.getBoundingClientRect();return badges.every(b=>
                b.right<=r.left||b.left>=r.right||b.bottom<=r.top||b.top>=r.bottom)};
            return previous.every(([el,box,text])=>el.isConnected&&el.textContent===text&&
                getComputedStyle(el).visibility==='visible'&&JSON.stringify(el.getBoundingClientRect())===box)
                &&badges.length===2&&badges[0].left>=0&&badges[1].right<=innerWidth
                &&badges[0].right<=first.left&&badges[1].left>=last.right&&items.every(clear)
                &&document.documentElement.scrollWidth<=innerWidth;
        }""")
    def scan(code):
        page.locator('#scanInput').fill(code);page.locator('#scanInput').press('Enter')
    def counter(total,success,fail):
        page.locator('#counter').evaluate('(e,t)=>e.textContent=t',f'累计扫描 {total} 次, 成功 {success} 次, 失败 {fail} 次')
    def toast(text):
        page.evaluate('(t)=>{const e=document.createElement("div");e.className="el-message el-message--error";e.setAttribute("role","alert");e.textContent=t;document.body.append(e);}',text)

    start()
    scan('TRACK-DEMO')
    # A normal order remark containing the same sentence must not classify a failure.
    page.evaluate('()=>{const e=document.createElement("p");e.textContent="已存在被扫描过的订单 DEMO";document.querySelector(".body-left").append(e);}')
    counter(6,5,1)
    panel.locator('.empty').filter(has_text='本次扫码失败').wait_for()
    assert panel.locator('.photo:visible,.remark-box:visible').count()==0
    # The error banner may arrive after the failed counter. Upgrade the reason when it arrives.
    message='已存在被扫描过的订单G20260101000000000000001'
    toast(message)
    verify()
    assert page.locator('#scanInput').evaluate('(e)=>e===document.activeElement')
    # Identical text in a new toast is still a fresh duplicate result.
    scan('TRACK-DEMO');toast(message)
    page.wait_for_timeout(250)
    assert panel.locator('.duplicate').count()==0
    expect(panel.locator('img.photo').first).to_be_visible()
    counter(7,5,2)
    verify()
    page.locator('.el-message').evaluate_all('(nodes)=>nodes.forEach(e=>e.remove())')
    page.wait_for_timeout(650)
    verify()
    (ROOT/'test-output').mkdir(exist_ok=True)
    page.screenshot(path=str(ROOT/'test-output/duplicate-notice.png'),full_page=True)
    # Next successful scan must clear duplicate state and render SKU information again.
    scan('TRACK-DEMO');counter(8,6,2)
    expect(panel.locator('.side-notice')).to_have_count(0)
    panel.locator('img.photo').first.wait_for()
    assert panel.locator('.duplicate').count()==0 and panel.locator('.photo').count()==2
    # Existing duplicate notice must not leak into a different failure.
    toast(message);scan('TRACK-OTHER');counter(9,6,3);toast('订单不存在')
    panel.locator('.empty').filter(has_text='本次扫码失败').wait_for()
    assert panel.locator('.duplicate,.photo').count()==0
    for code,reason in [('TRACK-OTHER',message),('TRACK-DEMO',message+'0'),
                        ('TRACK-DEMO',message+',G20260101000000000000003'),('合成物流商','扫码订单已重复')]:
        start();scan(code);toast(reason);counter(6,5,1)
        expect(panel.locator('.empty.duplicate')).to_have_text(MESSAGE)
        assert panel.locator('.photo,.remark-box').count()==0
    # The ERP may switch IDs before it replaces any SKU content. A failed
    # scan by itself must never authorize rebuilding the old product as new.
    start();scan('TRACK-OTHER');toast(message+'0');counter(6,5,1)
    expect(panel.locator('.empty.duplicate')).to_be_visible()
    page.evaluate("""()=>{
        document.querySelector('.shop .PRIMARY').textContent='G202601010000000000000010';
        document.querySelectorAll('.shop')[2].textContent='TRACK-OTHER';
        for(const row of document.querySelectorAll('tbody tr')){
            row.cells[0].textContent='G202601010000000000000010';
            row.cells[1].textContent='TRACK-OTHER';
        }
    }""")
    page.wait_for_timeout(700)
    assert panel.locator('.photo,.remark-box').count()==0

    # A genuine success and an immediate duplicate may both arrive before
    # the first result has passed the normal 140 ms stability check.
    start()
    page.evaluate("""()=>{
        const input=document.querySelector('#scanInput'),counter=document.querySelector('#counter');
        const submit=()=>{
            input.value='TRACK-NEXT';
            input.dispatchEvent(new Event('input',{bubbles:true}));
            input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
        };
        submit();
        document.querySelectorAll('.shop')[2].textContent='TRACK-NEXT';
        document.querySelector('.select-center .wrap').textContent='新款（39）';
        counter.textContent='累计扫描 6 次, 成功 6 次, 失败 0 次';
        submit();
        counter.textContent='累计扫描 7 次, 成功 6 次, 失败 1 次';
    }""")
    toast(message)
    expect(panel.locator('.side-notice.duplicate')).to_be_visible()
    expect(panel.locator('.name').first).to_have_text('新款（39）')
    page.wait_for_timeout(600)
    expect(panel.locator('img.photo')).to_have_count(2)
    page.evaluate("history.pushState({},'', '/order/startjob?taskId=other')")
    expect(panel.locator('.duplicate')).to_have_count(0)

    for count,notes,width,height in [(1,False,1920,920),(2,True,1366,640),(3,False,1536,730),(3,True,1280,720),(1,False,420,820)]:
        start(count,notes,width,height)
        page.locator('#scanInput').fill('')
        page.locator('#scanInput').press_sequentially('TRACK-DEMO',delay=6)
        page.locator('#scanInput').press('Enter')
        toast('扫码订单已重复');counter(6,5,1)
        verify()
        panel.screenshot(path=str(ROOT/f'test-output/duplicate-{count}-{width}.png'))
        if width==1920:
            assert panel.locator('.side-space').count()==1
            page.screenshot(path=str(ROOT/'test-output/duplicate-wide.png'))
    assert not errors,errors
    print('PASS: same nodes/geometry, wide and tight badges, 1–3 SKUs, both event orders, persistent notice, wrong order isolation, next scan.')
    browser.close()
