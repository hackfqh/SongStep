"""Bounded local two-stem separation; the Rust owner supervises cancellation."""
from pathlib import Path
import argparse
import hashlib
import json
import math
import os
import shutil
import ssl
import time
from http.client import IncompleteRead
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

PRESET = 'two-stem-v1-8s-overlap2-headroom'
HERE = Path(__file__).resolve().parent

def file_hash(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        while block := stream.read(1024 * 1024): digest.update(block)
    return digest.hexdigest()

def file_matches(path, size, digest):
    try: return Path(path).stat().st_size == size and file_hash(path) == digest
    except OSError: return False

def model_info(engine):
    models = json.loads((HERE / 'separation-models.json').read_text(encoding='utf-8'))
    if engine not in models: raise ValueError('未知分离模型')
    return models[engine]

def atomic_json(path, value):
    path = Path(path)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
    # Windows readers (and scanners) may briefly deny replacement of an open file.
    try:
        for attempt in range(8):
            try:
                os.replace(temp, path)
                return
            except PermissionError:
                if attempt == 7: raise
                time.sleep(.01 * (attempt + 1))
    finally:
        temp.unlink(missing_ok=True)

def status_writer(path):
    last_phase = None
    last_write = 0.
    def progress(phase, message, fraction=0.):
        nonlocal last_phase, last_write
        now = time.monotonic()
        if phase == last_phase and now - last_write < .25 and fraction < 1: return
        try:
            atomic_json(path, {'phase': phase, 'message': message, 'progress': max(0., min(1., fraction))})
        except PermissionError:
            # Status is advisory: never abort a download/inference for a locked UI snapshot.
            # Result publication still uses strict atomic_json and reports failures.
            return
        last_phase, last_write = phase, now
    return progress

def read_result(folder, key):
    try:
        result = json.loads((folder / 'result.json').read_text(encoding='utf-8'))
        if result['key'] != key or set(result['files']) != {'backing.wav', 'vocal.wav'}: return None
        for name, record in result['files'].items():
            if not file_matches(folder / name, record['size'], record['sha256']): return None
        return result
    except (OSError, ValueError, KeyError, TypeError): return None

def output_gain(peaks):
    if not peaks or any(not math.isfinite(p) or p < 0 for p in peaks):
        raise ValueError('分离结果含无效采样')
    return min(1., .98 / max(max(peaks), 1e-12))

def output_frames(frames, source_rate, target_rate):
    return (frames * target_rate + source_rate - 1) // source_rate

def publish(stage, target, build):
    # Parent is the selected output directory: never recreate a detached volume.
    stage.mkdir()
    backup = target.with_name(target.name + '.old-' + str(os.getpid()))
    moved = False
    try:
        result = build(stage)
        if target.exists(): os.replace(target, backup); moved = True
        try: os.replace(stage, target)
        except BaseException:
            if moved: os.replace(backup, target)
            raise
        if moved: shutil.rmtree(backup)
        return result
    finally:
        if stage.exists(): shutil.rmtree(stage)

def ensure_models(info, weights, progress):
    weights.mkdir(parents=True, exist_ok=True)
    for name, record in info['files'].items():
        target = weights / name
        if file_matches(target, record['size'], record['sha256']): continue
        bundled = HERE / 'separation-configs' / name
        if bundled.is_file():
            if not file_matches(bundled, record['size'], record['sha256']): raise ValueError('内置模型配置损坏')
            shutil.copy2(bundled, target)
            continue
        temp = target.with_suffix(target.suffix + '.download')
        errors = []
        attempts = [(url, attempt) for url in record['urls'] for attempt in range(3)]
        missing = set()
        for url, attempt in attempts:
            if url in missing: continue
            try:
                done = temp.stat().st_size if temp.exists() else 0
                if done > record['size']: temp.unlink(); done = 0
                if done == record['size']:
                    if file_matches(temp, record['size'], record['sha256']): os.replace(temp, target); break
                    temp.unlink(); done = 0
                headers = {'Range': f'bytes={done}-'} if done else {}
                with urlopen(Request(url, headers=headers), timeout=30) as response:
                    if done and response.status != 206: done = 0
                    if response.status == 206 and not response.headers.get('Content-Range', '').startswith(f'bytes {done}-'):
                        raise ValueError('模型下载续传范围不符')
                    with temp.open('ab' if done else 'wb') as stream:
                        while block := response.read(256 * 1024):
                            done += len(block)
                            if done > record['size']: raise ValueError('模型下载大小超出预期')
                            stream.write(block)
                            progress('downloading', f'首次下载 {info["label"]}：{done / 1024**2:.0f} / {record["size"] / 1024**2:.0f} MB', done / record['size'])
                if not file_matches(temp, record['size'], record['sha256']):
                    temp.unlink(missing_ok=True)
                    raise ValueError('模型下载校验失败')
                os.replace(temp, target)
                break
            except (URLError, TimeoutError, ConnectionError, ssl.SSLError, IncompleteRead, ValueError) as error:
                errors.append(f'{url}: {error}')
                if isinstance(error, HTTPError) and error.code in (403, 404): missing.add(url)
                elif attempt < 2: time.sleep(attempt + 1)
        else: raise ValueError('模型下载失败，可联网后重试：' + '; '.join(errors)[-500:])

def run(request):
    source = Path(request['source']); engine = request['engine']; info = model_info(engine)
    output = Path(request['outputRoot'])
    if not output.is_dir(): raise FileNotFoundError('保存文件夹不可用，请重新连接磁盘或在设置中选择其他位置')
    status = Path(request['status']); weights = Path(request['weights'])
    progress = status_writer(status)
    progress('preparing', '正在检查原唱和本地模型…')
    started = time.monotonic()
    key = hashlib.sha256((file_hash(source) + info['files'][info['checkpoint']]['sha256'] + info['files'][info['config']]['sha256'] + PRESET).encode()).hexdigest()
    target = output / key
    cached = read_result(target, key)
    if cached:
        return {**cached, 'directory': str(target), 'cached': True, 'elapsedSeconds': time.monotonic() - started}
    # Conservative preflight includes float input/resampling, two stems and weights.
    if shutil.disk_usage(output).free < 1024**3 + source.stat().st_size * 8:
        raise ValueError('可用磁盘空间不足，请至少留出1GB及音频处理空间后重试')
    ensure_models(info, weights, progress)
    progress('loading', '正在加载分离模型…')
    import numpy as np
    import soundfile as sf
    import torch
    from audio_separator.separator import Separator
    from audio_separator.separator.architectures import mdxc_separator
    class ArraySeparator(Separator):
        def check_ffmpeg_installed(self):
            # This worker uses array inference and SoundFile only; file export is unused.
            pass
        def download_model_files(self, model_filename):
            # Fixed, already verified local files: inference must work offline.
            if model_filename != info['checkpoint']: raise ValueError('模型名称不符')
            return model_filename, 'MDXC', info['label'], str(weights / model_filename), info['config']
    # The pinned MDXC module iterates its actual chunk starts through tqdm.
    # Forward these completed windows to the parent instead of estimating a timer.
    def windows(items, **kwargs):
        total = len(items)
        progress('separating', '正在提取伴奏和人声…', 0)
        for i, item in enumerate(items):
            yield item
            progress('separating', f'正在提取伴奏和人声：{i+1}/{total} 段', (i+1) / total)
    mdxc_separator.tqdm = windows
    separator = ArraySeparator(model_file_dir=str(weights), output_dir=str(output),
        normalization_threshold=1., amplification_threshold=0.,
        use_native_fp16=torch.backends.mps.is_available(),
        mdxc_params={'segment_size': 801, 'override_model_segment_size': True, 'batch_size': 1, 'overlap': 2, 'pitch_shift': 0})
    separator.load_model(info['checkpoint'])
    progress('preparing', '正在读取原唱…')
    audio, sr = sf.read(source, dtype='float32', always_2d=True)
    if not 0 < len(audio) / sr <= 1200 or audio.shape[1] not in (1, 2) or not np.isfinite(audio).all():
        raise ValueError('原唱采样、声道或时长无效')
    # This also leaves room for stems to exceed the mix peak before a shared export gain.
    input_gain = .25 / max(1., float(np.max(np.abs(audio))))
    inference = time.monotonic()
    raw = separator.separate_numpy(audio * input_gain, sample_rate=sr)
    inference_seconds = time.monotonic() - inference
    vocals = [s for n, s in raw.items() if n.lower() == 'vocals']
    backing = [s for n, s in raw.items() if n.lower() in ('other', 'instrumental')]
    if len(vocals) != 1 or len(backing) != 1: raise ValueError('分离输出音轨不完整')
    expected = output_frames(len(audio), sr, separator.sample_rate)
    stems = {'vocal.wav': vocals[0], 'backing.wav': backing[0]}
    peaks = []
    for name, stem in stems.items():
        if stem.shape != (expected, 2) or not np.isfinite(stem).all(): raise ValueError('分离输出长度或采样无效')
        peak = float(np.max(np.abs(stem)))
        if peak >= .99999: raise ValueError('分离峰值超出处理余量，原工程已保留')
        stem /= input_gain
        peaks.append(float(np.max(np.abs(stem))))
    gain = output_gain(peaks)
    progress('exporting', '正在保存并校验两条音轨…')
    def build(stage):
        files = {}
        for name, samples in stems.items():
            sf.write(stage / name, samples * gain, separator.sample_rate, subtype='FLOAT')
            written = sf.info(stage / name)
            if written.frames != expected or written.channels != 2: raise ValueError('音轨保存校验失败')
            files[name] = {'size': (stage / name).stat().st_size, 'sha256': file_hash(stage / name)}
        result = {'key': key, 'engine': engine, 'preset': PRESET, 'duration': len(audio) / sr,
                  'sampleRate': separator.sample_rate, 'frames': expected, 'outputGain': gain,
                  'device': str(separator.torch_device), 'inferenceSeconds': inference_seconds, 'files': files}
        atomic_json(stage / 'result.json', result)
        return result
    result = publish(Path(request['stage']), target, build)
    return {**result, 'directory': str(target), 'cached': False, 'elapsedSeconds': time.monotonic() - started}

if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('--input', required=True)
    args = parser.parse_args()
    request = json.loads(Path(args.input).read_text(encoding='utf-8'))
    parent = request.get('parentPid')
    if parent:
        from parent_guard import watch_parent
        watch_parent(parent)
    try:
        result = run(request)
        atomic_json(Path(request['result']), result)
    except Exception as error:
        atomic_json(Path(request['status']), {'phase': 'failed', 'message': str(error)[-1500:], 'progress': 0})
        raise
