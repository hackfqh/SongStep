"""Use the same verified range transport for the slow initial PyPI downloads."""
from concurrent.futures import ThreadPoolExecutor
import json
from urllib.request import urlopen
import download

download.DEST = download.ROOT / '.tools/separate-wheels'
download.DEST.mkdir(exist_ok=True)
packages = [('torch', '2.13.0'), ('scipy', '1.17.1'), ('onnxruntime', '1.32.0'),
            ('scikit-learn', '1.9.1'), ('cython', '3.3.2'), ('pillow', '13.0.0'),
            ('samplerate', '0.1.0'), ('resampy', '0.4.3'), ('onnx-weekly', None)]
def fetch_package(package):
    name, version = package
    endpoint = f'https://pypi.org/pypi/{name}/' + (f'{version}/' if version else '') + 'json'
    data = json.load(urlopen(endpoint, timeout=30))
    wheels = [f for f in data['urls'] if f['filename'].endswith('.whl') and
              ('cp311-cp311-macosx' in f['filename'] and 'arm64' in f['filename'] or
               'py3-none-any' in f['filename'] or 'py2.py3-none-any' in f['filename'])]
    if not wheels:
        print('SKIPPED', name, 'latest release has no matching wheel; use uv resolver/cache', flush=True)
        return
    wheel = sorted(wheels, key=lambda f: f['filename'])[-1]
    download.fetch(wheel['filename'], [wheel['url']], wheel['digests']['sha256'])
with ThreadPoolExecutor(max_workers=2) as pool:
    list(pool.map(fetch_package, packages))
