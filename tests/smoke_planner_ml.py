import base64
from playwright.sync_api import expect, sync_playwright

from smoke_planner import CHROME, HERE, PLANNER, ROOT, click_plan, marker, tool

SAMPLE = ROOT / 'demo' / 'sample-mall-blueprint.png'


def complete(page):
    page.wait_for_function("['complete', 'failed'].includes(state.detection.status)", timeout=45000)
    assert page.evaluate('state.detection.status') == 'complete'


def test():
    HERE.mkdir(exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROME, headless=True)
        context = browser.new_context(offline=True, accept_downloads=True, viewport={'width': 1440, 'height': 960})
        page = context.new_page()
        errors = []
        network = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: network.append(request.url) if request.url.startswith(('http:', 'https:')) else None)
        page.goto(PLANNER.as_uri())
        expect(page.locator('#route-summary strong')).to_have_text('West exit')
        page.locator('#plan-file').set_input_files(str(SAMPLE))
        complete(page)
        expect(page.locator('#floor-title')).to_have_text(SAMPLE.stem)
        expect(page.locator('#detection-message')).to_contain_text('Suggested 10 doors and 8 windows')
        expect(page.locator('#pending-count')).to_have_text('18 pending')
        assert page.evaluate('state.project.nodes.every(n => !n.verified && n.source === "model" && n.kind !== "exit")')

        known = {
            'door': [(76, 320), (974, 320), (170, 234), (470, 234), (747, 234), (884, 234),
                     (195, 402), (470, 402), (736, 402), (890, 402)],
            'window': [(175, 66), (422, 66), (692.5, 66), (890, 66), (185, 554), (486, 554),
                       (734.5, 554), (891.5, 554)],
        }
        for kind, centers in known.items():
            for x, y in centers:
                assert page.evaluate('''([kind,x,y]) => state.project.nodes.some(n =>
                    n.kind === kind && Math.hypot(n.x-x,n.y-y) < 6)''', [kind, x, y]), (kind, x, y)

        def closest(kind, x, y):
            return page.evaluate('''([kind,x,y]) => state.project.nodes.filter(n=>n.kind===kind).sort((a,b)=>
                 Math.hypot(x-a.x,y-a.y)-Math.hypot(x-b.x,y-b.y))[0].id''', [kind, x, y])

        west = closest('door', 76, 320)
        east = closest('door', 974, 320)
        food = closest('door', 470, 402)
        window = closest('window', 175, 66)
        dismissed = closest('window', 422, 66)
        tool(page, 'Select')
        marker(page, window).click()
        page.get_by_role('button', name='Change to door', exact=True).click()
        expect(marker(page, window)).to_have_attribute('data-kind', 'door')
        page.get_by_role('button', name='Change to window', exact=True).click()
        page.get_by_role('button', name='Move', exact=True).click()
        click_plan(page, .202, 66 / 620)
        expect(marker(page, window)).to_have_attribute('data-kind', 'window')
        assert page.evaluate('(id) => Math.abs(getNode(id).x - 212) < 3 && !getNode(id).bounds', window)
        page.get_by_role('button', name='Verify window', exact=True).click()
        expect(marker(page, window)).to_have_attribute('data-state', 'verified')
        marker(page, dismissed).click()
        page.get_by_role('button', name='Dismiss suggestion', exact=True).click()
        expect(marker(page, dismissed)).to_have_count(0)

        tool(page, 'Start')
        click_plan(page, 470 / 1050, 480 / 620)
        start = page.evaluate('state.project.startId')
        tool(page, 'Point')
        click_plan(page, 470 / 1050, 320 / 620)
        middle = page.evaluate('state.selected')
        tool(page, 'Connect')
        for identifier in [start, window, food, middle, west]:
            marker(page, identifier).click()
        assert page.evaluate('(id) => !state.project.links.some(link => link.includes(id))', window)
        tool(page, 'Connect')
        marker(page, middle).click()
        marker(page, east).click()
        no_route = page.locator('#route-summary strong')
        expect(no_route).to_have_text('No verified route available')

        tool(page, 'Select')
        marker(page, west).click()
        page.get_by_role('button', name='Verify door', exact=True).click()
        expect(no_route).to_have_text('No verified route available')
        page.get_by_role('button', name='Confirm as exit', exact=True).click()
        expect(no_route).to_have_text('No verified route available')
        marker(page, east).click()
        page.get_by_role('button', name='Confirm as exit', exact=True).click()
        marker(page, food).click()
        page.get_by_role('button', name='Verify door', exact=True).click()
        expect(no_route).to_have_text('Exit 1')
        page.get_by_role('button', name='Block Exit 1', exact=True).click()
        expect(no_route).to_have_text('Exit 2')
        page.evaluate('window.print = () => { window.didPrint = true; }')
        page.get_by_role('button', name='Print map', exact=True).click()
        page.wait_for_function('window.didPrint')
        expect(page.locator('#print-route')).to_contain_text('Exit 2')
        expect(page.locator('#print-blocked')).to_contain_text('Blocked in this drill: Exit 1')

        with page.expect_download() as downloading:
            page.get_by_role('button', name='Save project', exact=True).click()
        project_file = HERE / 'sample-ml-project.json'
        downloading.value.save_as(str(project_file))
        page.get_by_role('button', name='Load sample', exact=True).click()
        expect(no_route).to_have_text('West exit')
        page.locator('#project-file').set_input_files(str(project_file))
        expect(no_route).to_have_text('Exit 2')
        expect(marker(page, dismissed)).to_have_count(0)
        expect(marker(page, window)).to_have_attribute('data-state', 'verified')
        expect(marker(page, east)).to_have_attribute('data-kind', 'exit')

        pdf = context.new_page()
        image = base64.b64encode(SAMPLE.read_bytes()).decode('ascii')
        pdf.set_content(f'''<style>html, body {{margin: 0}} img {{width: 1050px; height: 620px; display: block}}</style>
            <img src="data:image/png;base64,{image}">''')
        pdf.locator('img').evaluate('image => image.decode()')
        pdf_file = HERE / 'ML sample input.pdf'
        pdf.pdf(path=str(pdf_file), width='1050px', height='620px')
        pdf.close()
        page.locator('#plan-file').set_input_files(str(pdf_file))
        expect(page.locator('#floor-title')).to_have_text('ML sample input', timeout=15000)
        complete(page)
        detected = page.evaluate('state.detection')
        assert detected['doors'] >= 8 and detected['windows'] >= 7, detected
        assert page.evaluate('state.project.nodes.every(n=>n.kind!=="exit" && !n.verified)')
        assert not errors, errors
        assert not network, network
        print(f'Offline PNG detected all 10 doors and 8 windows. PDF detected {detected["doors"]} doors and {detected["windows"]} windows.')
        print('Passed review, relabel, move, dismiss, window isolation, explicit exits, routing, rerouting, print, save, and reopen.')
        browser.close()


if __name__ == '__main__':
    test()
