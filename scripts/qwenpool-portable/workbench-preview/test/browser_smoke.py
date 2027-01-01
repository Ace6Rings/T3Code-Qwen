# SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings (AI-assisted development)
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
PAGE=(ROOT/'index.html').as_uri()
SHOT=ROOT/'screenshots'
SHOT.mkdir(exist_ok=True)
EDGE=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
def exercise(browser,mobile):
    viewport={'width':390,'height':844} if mobile else {'width':1280,'height':850}
    ctx=browser.new_context(viewport=viewport,device_scale_factor=1,is_mobile=mobile,has_touch=mobile,color_scheme='light')
    external=[]; errors=[]
    # The document is a local static fixture. Abort all HTTP(S) in its browser context.
    ctx.route('**/*',lambda route: (external.append(route.request.url),route.abort()) if route.request.url.startswith(('http://','https://')) else route.continue_())
    page=ctx.new_page()
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(PAGE,wait_until='domcontentloaded')
    page.wait_for_function('window.QPPreviewLogic !== undefined')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert page.get_by_text('Offline fixture.',exact=True).is_visible()
    tag='mobile' if mobile else 'desktop'
    page.screenshot(path=str(SHOT/(tag+'-home.png')))
    page.get_by_role('button',name='Try a scoped sample').click()
    page.get_by_role('button',name='Review task').click()
    assert page.locator('dialog[open]').is_visible()
    assert page.locator('#budget-summary').inner_text().startswith('Route: Swift IQ3')
    assert page.evaluate('document.querySelector("dialog").getBoundingClientRect().width <= innerWidth')
    page.locator('#output').fill('193')
    assert page.locator('#mock-submit').is_disabled()
    page.locator('#output').fill('128')
    assert page.locator('#mock-submit').is_enabled()
    page.locator('#review-dialog').evaluate('(dialog)=>{dialog.scrollTop=0;}')
    assert page.locator('#review-title').is_visible()
    page.screenshot(path=str(SHOT/(tag+'-review.png')))
    page.get_by_role('button',name='Simulate leaf review').click()
    assert page.get_by_text('Owner review (mock)',exact=True).is_visible()
    page.screenshot(path=str(SHOT/(tag+'-status.png')))
    page.get_by_role('button',name='Simulate approval').click()
    assert page.get_by_text('Running (mock)',exact=True).is_visible()
    page.get_by_role('button',name='Simulate completion').click()
    assert page.get_by_text('Candidate (mock)',exact=True).is_visible()
    if mobile: page.get_by_role('button',name='Close',exact=True).click()
    assert page.get_by_text('Synthetic candidate only.',exact=False).is_visible()
    page.get_by_role('button',name='New',exact=True).click()
    page.get_by_role('button',name='Preview layered workflow').click()
    page.get_by_role('button',name='Review plan').click()
    assert page.locator('#layer-cards .tier').count()==3
    page.locator('#profile').select_option('local-parent')
    assert page.locator('#layer-cards .tier').count()==2
    page.locator('#profile').select_option('hybrid')
    page.screenshot(path=str(SHOT/(tag+'-layered.png')))
    page.get_by_role('button',name='Show fixture plan').click()
    assert page.get_by_text('Workflow preview',exact=True).is_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    if mobile:
        page.get_by_role('button',name='Open navigation').click()
        assert page.locator('#workspace-nav').is_visible()
    page.locator('.nav-row[data-nav="settings"]').click()
    assert page.locator('#panel-settings').is_visible()
    page.locator('#theme').select_option('dark')
    assert page.locator('[data-qp-workspace]').get_attribute('data-theme')=='dark'
    page.screenshot(path=str(SHOT/(tag+'-dark-settings.png')))
    if mobile: page.locator('#status-close').click()
    page.locator('#reset').click()
    assert page.locator('#hero').is_visible()
    page.screenshot(path=str(SHOT/(tag+'-dark-home.png')))
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert page.evaluate('typeof window.QPPreviewUI.mountQwenPoolPreview === "function"')
    assert not external,external
    assert not errors,errors
    ctx.close()
    print('PASS',tag,'viewport',viewport,'review caps, job transitions, layer roles, no page errors or external HTTP(S)')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=EDGE,headless=True,args=['--disable-background-networking','--disable-default-apps','--no-first-run'])
    try:
        exercise(browser,False)
        exercise(browser,True)
    finally: browser.close()

