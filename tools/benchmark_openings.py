import argparse
import base64
from collections import defaultdict
import json
from math import hypot
import mimetypes
import os
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parent.parent
LABELS = ROOT / 'benchmarks' / 'openings.json'
APP = ROOT / 'demo' / 'evacuation-planner.html'
KINDS = ('door', 'window')
MODES = ('original', 'sketch', 'auto')


def match_centers(expected, predicted, radius):
    candidates = [
        sorted((hypot(x - px, y - py), j) for j, (px, py) in enumerate(predicted)
               if hypot(x - px, y - py) <= radius)
        for x, y in expected
    ]
    matches = {}

    def assign(index, visited):
        for _, candidate in candidates[index]:
            if candidate in visited:
                continue
            visited.add(candidate)
            if candidate not in matches or assign(matches[candidate], visited):
                matches[candidate] = index
                return True
        return False

    for index in range(len(expected)):
        assign(index, set())
    return matches


def scores(tp, fp, fn):
    precision = tp / (tp + fp) if tp + fp else 0
    recall = tp / (tp + fn) if tp + fn else 0
    f1 = 2 * tp / (2 * tp + fp + fn) if tp + fp + fn else 0
    return {
        'tp': tp, 'fp': fp, 'fn': fn,
        'precision': round(precision, 4), 'recall': round(recall, 4), 'f1': round(f1, 4),
    }


def measure(labels, modes, executable, app, kinds=KINDS):
    totals = defaultdict(lambda: [0, 0, 0])
    results = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=executable, headless=True)
        page = browser.new_page(offline=True)
        page.goto(app.resolve().as_uri())
        for plan in labels['plans']:
            filename = ROOT / plan['path']
            with Image.open(filename) as image:
                width, height = image.size
            original_width, original_height = plan.get('original_size', [width, height])
            mime = mimetypes.guess_type(filename)[0]
            image_url = f'data:{mime};base64,' + base64.b64encode(filename.read_bytes()).decode('ascii')
            for mode in modes:
                scan = page.evaluate('''async ({url, mode}) => {
                  const image = await imageFromUrl(url);
                  const raster = scaledCanvas(image.naturalWidth, image.naturalHeight);
                  raster.getContext('2d').drawImage(image, 0, 0, raster.width, raster.height);
                  const scan = await openingDetector.scan(raster, () => true, mode);
                  return { ...scan, width: raster.width, height: raster.height };
                }''', {'url': image_url, 'mode': mode})
                record = {'plan': plan['id'], 'group': plan['group'], 'mode': mode,
                          'enhancement_used': scan['enhanced'], 'classes': {}, 'predictions': []}
                for kind in kinds:
                    expected = [(x * width / original_width, y * height / original_height) for x, y in plan[kind]]
                    predictions = [item for item in scan['suggestions'] if item['kind'] == kind]
                    positions = [(item['x'] * width / scan['width'], item['y'] * height / scan['height']) for item in predictions]
                    matches = match_centers(expected, positions, hypot(width, height) * labels['match_radius_diagonal_fraction'])
                    counts = [len(matches), len(predictions) - len(matches), len(expected) - len(matches)]
                    record['classes'][kind] = scores(*counts)
                    for i, (x, y) in enumerate(positions):
                        record['predictions'].append({'kind': kind, 'x': round(x, 1), 'y': round(y, 1), 'matched': i in matches})
                    total = totals[plan['group'], mode, kind]
                    for index, count in enumerate(counts):
                        total[index] += count
                results.append(record)
                print(plan['id'], mode, record['classes'], flush=True)
        browser.close()

    breakdown = [dict(group=group, mode=mode, kind=kind, **scores(*counts))
                 for (group, mode, kind), counts in sorted(totals.items())]
    return {'match_radius_diagonal_fraction': labels['match_radius_diagonal_fraction'],
            'summary': breakdown, 'plans': results}


def main():
    parser = argparse.ArgumentParser(description='Measure door and window detection in offline Chrome.')
    parser.add_argument('--mode', choices=MODES, action='append', help='Defaults to the digital baseline and Auto.')
    parser.add_argument('--kind', choices=KINDS, help='Score just one class. Defaults to both doors and windows.')
    parser.add_argument('--labels', type=Path, default=LABELS)
    parser.add_argument('--app', type=Path, default=APP, help='Use an earlier generated HTML file for comparisons.')
    parser.add_argument('--output', type=Path, default=ROOT / 'benchmarks' / 'results.json')
    args = parser.parse_args()
    labels = json.loads(args.labels.read_text(encoding='utf-8'))
    kinds = (args.kind,) if args.kind else KINDS
    for plan in labels['plans']:
        for kind in kinds:
            if kind not in plan:
                parser.error(f"{plan['id']} has no {kind} labels. Use --kind for a single-class benchmark.")
    results = measure(labels, args.mode or ('original', 'auto'), os.environ.get('PLANNER_CHROME'), args.app, kinds)
    args.output.write_text(json.dumps(results, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
