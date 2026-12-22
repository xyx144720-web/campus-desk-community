#!/usr/bin/env python3
"""Browser regression; only synthetic data, no real network. Requires playwright with Chromium."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
def test(p, browser):
    context=browser.new_context(viewport={"width":390,"height":844},service_workers="block")
    errors=[];remote=[]
    context.on("request",lambda req: remote.append(req.url) if req.url.startswith(("http:","https:")) else None)
    page=context.new_page()
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.goto((root/'dist/offline/index.html').as_uri())
    page.wait_for_timeout(250)
    assert page.locator('[data-a="study-map"]').count()>=1
    assert page.evaluate("S.courses.length") == 0
    assert page.evaluate("SYNC_URL") is None
    page.locator('[data-a="study-map"]').first.click()
    page.get_by_role('button',name='添加规划课程').first.click()
    page.locator('#plan-title').fill('虚构测试课程')
    page.locator('#plan-credit').fill('2.5')
    page.locator('#plan-term').select_option('1')
    page.locator('[data-sub="ok"]').click()
    assert page.get_by_text("虚构测试课程",exact=True).count()==1
    page.locator('[data-a="study-credit"]').first.click()
    page.locator('#study-award').fill('2.5')
    page.locator('#study-verified').check()
    page.locator('[data-sub="ok"]').click()
    assert page.evaluate("S.earnedV1[0].units")==250
    page.get_by_role('button',name='设置毕业总目标').click()
    page.locator('#study-goal').fill('120')
    page.locator('[data-sub="ok"]').click()
    assert page.evaluate("S.curriculumV1.goal")==120
    page.reload()
    page.locator('[data-a="study-map"]').first.click()
    assert page.get_by_text('虚构测试课程',exact=True).count()==1
    assert page.evaluate("S.earnedV1[0].units")==250
    assert page.evaluate("S.curriculumV1.goal")==120
    assert not remote, remote
    assert not errors, errors
    context.close()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("CHROMIUM_EXECUTABLE"),args=["--no-sandbox"])
    test(p,browser)
    browser.close()
print('PASS: offline blank default, no network, responsive view, planning entry, real credit logging, editable goal, local persistence')
