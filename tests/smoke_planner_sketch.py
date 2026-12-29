from math import cos, hypot, radians, sin

from PIL import Image
from playwright.sync_api import expect, sync_playwright

from smoke_planner import CHROME, HERE, PLANNER, ROOT


PHOTO = ROOT / 'benchmarks' / 'inputs' / 'grid-paper-photo.jpg'
DOORS = [(605, 896), (902, 809)]
WINDOWS = [(550, 231), (1018, 229)]


def upload(page, file):
    page.locator('#plan-file').set_input_files(str(file))
    expect(page.locator('#floor-title')).to_have_text(file.stem)
    page.wait_for_function("state.detection.status === 'complete'", timeout=150000)
    assert page.evaluate('state.detection.enhanced')
    return page.evaluate('state.project.nodes')


def assert_openings(nodes, kind, centers, radius):
    for x, y in centers:
        assert any(node['kind'] == kind and hypot(node['x'] - x, node['y'] - y) < radius for node in nodes), (kind, x, y)


def test():
    HERE.mkdir(exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROME, headless=True)
        context = browser.new_context(offline=True, viewport={'width': 1380, 'height': 960})
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(PLANNER.as_uri())

        nodes = upload(page, PHOTO)
        assert len(nodes) == 4
        assert all(not node['verified'] and node['kind'] != 'exit' for node in nodes)
        with Image.open(PHOTO) as image:
            width, height = image.size
            scale_x, scale_y = width / 1448, height / 1086
            radius = .015 * hypot(width, height)
            assert_openings(nodes, 'door', [(x * scale_x, y * scale_y) for x, y in DOORS], radius)
            assert_openings(nodes, 'window', [(x * scale_x, y * scale_y) for x, y in WINDOWS], radius)
            page.screenshot(path=str(HERE / 'sketch-review.png'))

            degrees = 7
            rotated = image.rotate(degrees, resample=Image.Resampling.BICUBIC, expand=True, fillcolor='#fff')
            rotated_file = HERE / 'rotated-grid-paper-photo.jpg'
            rotated.save(rotated_file, quality=93)
            rw, rh = rotated.size

        page.get_by_label('Scan mode').select_option('sketch')
        nodes = upload(page, rotated_file)
        theta = radians(degrees)
        transformed = []
        for x, y in WINDOWS:
            dx, dy = x * scale_x - width / 2, y * scale_y - height / 2
            transformed.append((rw / 2 + dx * cos(theta) + dy * sin(theta), rh / 2 - dx * sin(theta) + dy * cos(theta)))
        assert_openings(nodes, 'window', transformed, .015 * hypot(rw, rh))
        assert not errors, errors

        page.get_by_role('button', name='Load sample', exact=True).click()
        page.get_by_role('button', name='Block West exit', exact=True).click()
        expect(page.locator('#route-summary strong')).to_have_text('East exit')
        page.screenshot(path=str(HERE / 'route-drill.png'))
        print('Passed automatic sketch upload, both annotated doors and windows, rotated-window mapping, and drill rerouting.')
        browser.close()


if __name__ == '__main__':
    test()
