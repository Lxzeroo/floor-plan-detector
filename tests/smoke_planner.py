import os
from pathlib import Path
import re

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parent.parent
HERE = ROOT / 'tests' / '.tmp'
PLANNER = ROOT / 'demo' / 'evacuation-planner.html'
CHROME = os.environ.get('PLANNER_CHROME')


def click_plan(page, x, y):
    box = page.locator('#map').bounding_box()
    page.mouse.click(box['x'] + box['width'] * x, box['y'] + box['height'] * y)


def tool(page, name):
    page.get_by_role('group', name='Map tools').get_by_role('button', name=name, exact=True).click()


def marker(page, identifier):
    return page.locator(f'.marker[data-id="{identifier}"]')


def test():
    HERE.mkdir(exist_ok=True)
    image_path = HERE / 'Test floor.png'
    floor = Image.new('RGB', (1000, 600), 'white')
    draw = ImageDraw.Draw(floor)
    for segment in [(80, 80, 920, 80), (80, 520, 920, 520), (80, 80, 80, 520), (920, 80, 920, 520)]:
        draw.line(segment, fill='#25382d', width=5)
    floor.save(image_path)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True)
        context = browser.new_context(viewport={'width': 1440, 'height': 960}, offline=True, accept_downloads=True)
        page = context.new_page()
        errors = []
        network = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: network.append(request.url) if request.url.startswith(('http:', 'https:')) else None)
        page.goto(PLANNER.as_uri(), wait_until='load')
        expect(page.locator('#route-summary strong')).to_have_text('West exit')
        page.screenshot(path=str(HERE / 'planner-desktop.png'))
        page.get_by_role('button', name='Block West exit', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('East exit')
        expect(page.locator('#route-badge')).to_have_text('Blocked-exit drill')
        page.evaluate('window.print = () => { window.didPrint = true; }')
        page.get_by_role('button', name='Print map', exact=True).click()
        page.wait_for_function('window.didPrint')
        expect(page.locator('#print-route')).to_contain_text('East exit')
        expect(page.locator('#print-blocked')).to_contain_text('West exit')
        printed = page.pdf(path=str(HERE / 'sample-print.pdf'), prefer_css_page_size=True, print_background=True)
        assert len(re.findall(rb'/Type\s*/Page\b', printed)) == 1, 'Drill map must fit on one printed page'
        page.get_by_role('button', name='Block East exit', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('No verified route available')
        page.get_by_role('button', name='Unblock all', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('West exit')

        marker(page, 'food').click()
        page.get_by_role('button', name='Mark unverified').click()
        expect(page.locator('#route-summary strong')).to_have_text('No verified route available')
        page.get_by_role('button', name='Verify door', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('West exit')
        marker(page, 'shops').click()
        page.get_by_role('button', name='Verify door', exact=True).click()
        expect(page.locator('#pending-count')).to_have_text('0 pending')

        page.locator('#plan-file').set_input_files(str(image_path))
        page.get_by_role('button', name='Replace', exact=True).click()
        expect(page.locator('#floor-title')).to_have_text('Test floor')
        page.wait_for_function("state.detection.status === 'complete'", timeout=45000)
        expect(page.locator('.marker[data-state="verified"]')).to_have_count(0)
        tool(page, 'Start')
        click_plan(page, .30, .58)
        tool(page, 'Door')
        click_plan(page, .45, .58)
        tool(page, 'Exit')
        click_plan(page, .67, .58)
        click_plan(page, .83, .58)
        ids = page.evaluate('state.project.nodes.filter(node => !node.source).map(node => node.id)')
        assert len(ids) == 4
        tool(page, 'Connect')
        for identifier in [ids[0], ids[1], ids[2]]:
            marker(page, identifier).click()
        tool(page, 'Connect')
        marker(page, ids[1]).click()
        marker(page, ids[3]).click()
        expect(page.locator('#route-summary strong')).to_have_text('No verified route available')
        tool(page, 'Select')
        for identifier in ids[2:]:
            marker(page, identifier).click()
            page.get_by_role('button', name='Verify exit', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('No verified route available')
        marker(page, ids[1]).click()
        page.get_by_role('button', name='Verify door', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('Exit 1')
        page.get_by_role('button', name='Block Exit 1', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('Exit 2')
        tool(page, 'Scale')
        click_plan(page, .30, .35)
        click_plan(page, .50, .35)
        page.get_by_label('Distance in metres').fill('20')
        page.get_by_role('button', name='Apply scale').click()
        expect(page.locator('#route-summary p')).to_have_text(re.compile(r'53(?:\.\d)? m'))
        with page.expect_download() as downloading:
            page.get_by_role('button', name='Save project').click()
        project_path = HERE / 'test-project.json'
        downloading.value.save_as(str(project_path))
        page.get_by_role('button', name='Load sample', exact=True).click()
        expect(page.locator('#floor-title')).to_have_text('Mall · Ground floor')
        page.locator('#project-file').set_input_files(str(project_path))
        expect(page.locator('#route-summary strong')).to_have_text('Exit 2')

        pdf_page = context.new_page()
        pdf_page.set_content('''<article style="break-after:page"><p>Ground floor</p></article>
            <article><p>Upper floor</p><div style="background:#ad2018;width:100px;height:100px"></div></article>''')
        pdf_path = HERE / 'Test multi floor.pdf'
        pdf_page.pdf(path=str(pdf_path), print_background=True)
        pdf_page.close()
        page.locator('#plan-file').set_input_files(str(pdf_path))
        dialog = page.get_by_role('dialog', name='Choose a floor plan page')
        expect(dialog).to_be_visible(timeout=15000)
        dialog.get_by_label('Page number').fill('2')
        dialog.get_by_role('button', name='Open page').click()
        expect(page.locator('#floor-source')).to_have_text('Test multi floor.pdf · page 2', timeout=15000)
        assert page.evaluate('''() => {
          const canvas = document.querySelector('#map');
          const samples = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          for (let i = 0; i < samples.length; i += 4) {
            if (samples[i] === 173 && samples[i + 1] === 32 && samples[i + 2] === 24) return true;
          }
          return false;
        }'''), 'Page two content should appear on the canvas'
        page.locator('#plan-file').set_input_files(str(pdf_path))
        expect(dialog).to_be_visible(timeout=15000)
        dialog.get_by_role('button', name='Open page').click()
        expect(page.locator('#floor-source')).to_have_text('Test multi floor.pdf · page 1', timeout=15000)

        page.set_viewport_size({'width': 390, 'height': 844})
        page.get_by_role('button', name='Load sample', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('West exit')
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Mobile page must not overflow'
        page.screenshot(path=str(HERE / 'planner-mobile.png'), full_page=True)
        assert not errors, errors
        assert not network, network
        browser.close()
        print('Passed: local image/PDF upload, review, routing, blocked exits, scale, print, project save/reopen, mobile layout, and offline use.')


if __name__ == '__main__':
    test()
