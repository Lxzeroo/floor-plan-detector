import base64
import gzip
import json
from pathlib import Path
from shutil import copyfileobj
import tarfile
from urllib.request import urlopen
from zipfile import ZipFile


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUTPUT = ROOT / 'demo' / 'evacuation-planner.html'
CACHE = HERE / '.cache'
MODEL_REVISION = '9987ced5ca7bb72e705937260c90c9fb9222d800'
MODEL_REPO = 'thatguywhodoestecheverysatnight/FloorPlanNet'
ORT_REPO = 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.24.3'
ASSETS = {
    'pdfjs-dist-5.4.624.tgz': 'https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-5.4.624.tgz',
    'onnxruntime-web-1.24.3.tgz': 'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.24.3.tgz',
    'floorplannet-source.zip': f'https://codeload.github.com/{MODEL_REPO}/zip/{MODEL_REVISION}',
    'onnx-LICENSE.txt': f'{ORT_REPO}/LICENSE',
    'onnx-ThirdPartyNotices.txt': f'{ORT_REPO}/ThirdPartyNotices.txt',
}


def asset(name):
    destination = CACHE / name
    if not destination.exists():
        CACHE.mkdir(exist_ok=True)
        pending = destination.with_suffix(destination.suffix + '.part')
        print(f'Downloading {name}', flush=True)
        with urlopen(ASSETS[name], timeout=60) as response, pending.open('wb') as target:
            copyfileobj(response, target)
        pending.replace(destination)
    return destination


def read(name):
    return (ROOT / 'src' / name).read_text(encoding='utf-8')


def embed_pdf():
    bundle = {}
    licenses = []
    with tarfile.open(asset('pdfjs-dist-5.4.624.tgz'), 'r:gz') as archive:
        for member in archive.getmembers():
            if not member.isfile():
                continue
            name = member.name.removeprefix('package/')
            is_module = name in {'build/pdf.min.mjs', 'build/pdf.worker.min.mjs'}
            is_resource = name.startswith(('cmaps/', 'standard_fonts/', 'wasm/'))
            if not (is_module or is_resource or name == 'LICENSE'):
                continue
            content = archive.extractfile(member).read()
            if Path(name).name.startswith('LICENSE'):
                licenses.append(f'{name}\n{content.decode("utf-8", errors="replace")}')
            elif is_module or is_resource:
                bundle[name] = base64.b64encode(content).decode('ascii')
    if not {'build/pdf.min.mjs', 'build/pdf.worker.min.mjs'} <= bundle.keys():
        raise ValueError('Missing PDF.js modules')
    notices = '\n\n'.join(licenses).replace('</script', '<\\/script')
    return (f'<script type="application/json" id="pdf-bundle">{json.dumps(bundle)}</script>\n'
            f'<script type="text/plain" id="pdf-notices">{notices}</script>')


def embed_ml():
    with ZipFile(asset('floorplannet-source.zip')) as archive:
        if archive.comment.decode('ascii') != MODEL_REVISION:
            raise ValueError('The FloorPlanNet model archive is from the wrong revision')
        root = archive.namelist()[0].split('/')[0]
        model = archive.read(f'{root}/web/public/models/floorplannet_lite.onnx')
        model_license = archive.read(f'{root}/LICENSE').decode('utf-8')
        model_card = archive.read(f'{root}/web/public/models/model-card.json').decode('utf-8')
    with tarfile.open(asset('onnxruntime-web-1.24.3.tgz'), 'r:gz') as archive:
        runtime = archive.extractfile('package/dist/ort.wasm.bundle.min.mjs').read()
        wasm = archive.extractfile('package/dist/ort-wasm-simd-threaded.wasm').read()
    bundle = {name: base64.b64encode(gzip.compress(data, mtime=0)).decode('ascii')
              for name, data in [('runtime', runtime), ('wasm', wasm), ('model', model)]}
    notices = '\n\n'.join([
        'FloorPlanNet Lite: https://github.com/thatguywhodoestecheverysatnight/FloorPlanNet',
        f'Model source revision: {MODEL_REVISION}', model_license, model_card,
        'Microsoft ONNX Runtime Web 1.24.3: https://github.com/microsoft/onnxruntime',
        asset('onnx-LICENSE.txt').read_text(encoding='utf-8'),
        asset('onnx-ThirdPartyNotices.txt').read_text(encoding='utf-8'),
    ]).replace('</script', '<\\/script')
    return (f'<script type="application/json" id="ml-bundle">{json.dumps(bundle)}</script>\n'
            f'<script type="text/plain" id="ml-notices">{notices}</script>')


def build():
    html = read('planner.html')
    scripts = '\n\n'.join(read(name) for name in (
        'planner-core.js', 'planner-drawing.js', 'planner-pdf.js', 'planner-sketch.js',
        'planner-wall-openings.js', 'planner-ml.js', 'planner-app.js',
    ))
    html = html.replace('/* EMBED_STYLES */', read('planner.css'))
    html = html.replace('/* EMBED_SCRIPTS */', scripts)
    html = html.replace('<!-- EMBED_PDF -->', embed_pdf())
    html = html.replace('<!-- EMBED_ML -->', embed_ml())
    OUTPUT.write_text(html, encoding='utf-8', newline='\n')
    print(f'Built {OUTPUT.relative_to(ROOT)}')


if __name__ == '__main__':
    build()
