"""Fetch experiment weights with the pinned package's published checksums."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.request import Request, urlopen
import hashlib
import json
import os
import time

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / '.tools/separate-models'
DEST.mkdir(exist_ok=True)
PACKAGE = next((ROOT / '.tools/uv-cache/archive-v0').glob('*/audio_separator/model-checksums.json'))
CHECKSUMS = json.loads(PACKAGE.read_text())['sha256']
NAMES = ['vocals_mel_band_roformer.ckpt', 'vocals_mel_band_roformer.yaml',
         'model_bs_roformer_ep_317_sdr_12.9755.ckpt', 'model_bs_roformer_ep_317_sdr_12.9755.yaml']

def fetch(name, urls=None, expected=None):
    target = DEST / name
    checksum = expected or CHECKSUMS[name]
    if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == checksum:
        print('CACHED', name, flush=True)
        return
    config_prefix = 'mdx_model_data/mdx_c_configs/' if name.endswith('.yaml') else ''
    urls = urls or ['https://github.com/nomadkaraoke/python-audio-separator/releases/download/model-configs/' + name,
                    'https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/' + config_prefix + name]
    for url in urls:
        try:
            temporary = target.with_suffix(target.suffix + '.download')
            # Only the tiny probe is transferred before the bounded range requests.
            with urlopen(Request(url, headers={'Range': 'bytes=0-0'}), timeout=45) as response:
                content_range = response.headers.get('Content-Range')
                if response.status != 206 or not content_range:
                    raise RuntimeError('Source does not support ranges')
                size = int(content_range.rsplit('/', 1)[1])
                response.read(1)
            print('DOWNLOADING', name, size, 'with 8 bounded requests', flush=True)
            chunk = 4 * 1024 * 1024
            marker = target.with_suffix(target.suffix + '.ranges.json')
            done = set(json.loads(marker.read_text())) if marker.exists() and temporary.exists() else set()
            fd = os.open(temporary, os.O_CREAT | os.O_RDWR, 0o644)
            os.ftruncate(fd, size)
            def part(start):
                end = min(start + chunk, size) - 1
                expected_range = f'bytes {start}-{end}/{size}'
                for attempt in range(3):
                    try:
                        req = Request(url, headers={'Range': f'bytes={start}-{end}'})
                        with urlopen(req, timeout=60) as stream:
                            if stream.status != 206 or stream.headers.get('Content-Range') != expected_range:
                                raise RuntimeError('Unexpected range response')
                            position = start
                            while block := stream.read(256 * 1024):
                                if position + len(block) > end + 1:
                                    raise RuntimeError('Oversized range response')
                                os.pwrite(fd, block, position)
                                position += len(block)
                            if position != end + 1: raise RuntimeError('Truncated range response')
                        return start
                    except Exception:
                        if attempt == 2: raise
            reported = time.monotonic()
            try:
                with ThreadPoolExecutor(max_workers=8) as pool:
                    futures = [pool.submit(part, start) for start in range(0, size, chunk) if start not in done]
                    for future in as_completed(futures):
                        done.add(future.result())
                        marker.write_text(json.dumps(sorted(done)))
                        if time.monotonic() - reported >= 20:
                            received = sum(min(chunk, size - start) for start in done)
                            print('PROGRESS', name, round(received / size * 100, 1), '%', flush=True)
                            reported = time.monotonic()
            finally:
                os.close(fd)
            digest = hashlib.sha256()
            with temporary.open('rb') as stream:
                while block := stream.read(4 * 1024 * 1024): digest.update(block)
            if digest.hexdigest() != checksum:
                raise RuntimeError('Checksum mismatch: ' + name)
            temporary.replace(target)
            marker.unlink(missing_ok=True)
            print('VERIFIED', name, digest.hexdigest(), flush=True)
            return
        except Exception as error:
            print('SOURCE_FAILED', name, str(error), flush=True)
    raise RuntimeError('All download sources failed: ' + name)

if __name__ == '__main__':
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(fetch, NAMES))
