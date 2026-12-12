"""Local Beat This inference. Audio never leaves the computer.

Stdout is one JSON object. Dependencies are imported only for actual inference,
so validation/cache tests run without PyTorch. The cache includes file content,
checkpoint content and the worker protocol version.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import statistics
import sys
import time

PROTOCOL = "rap-beat-this-1.1.0-v2"
_THREADS_CONFIGURED = False
MODELS = {"small": "small0", "full": "final0"}
WEIGHT_HASHES = {
    "small": "6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b",
    "full": "8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331",
}


def cache_key(audio_hash, model, weights_hash):
    return hashlib.sha256(f"{PROTOCOL}:{audio_hash}:{model}:{weights_hash}".encode()).hexdigest()


def digest(path):
    value = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def summarize(beats, downbeats, duration):
    if not math.isfinite(duration) or duration <= 0 or duration > 1200:
        raise ValueError("模型音频时长无效")
    beats = [float(t) for t in beats]
    downbeats = [float(t) for t in downbeats]
    if len(beats) < 2 or any(not math.isfinite(t) or t < 0 or t > duration for t in beats):
        raise ValueError("模型未找到足够的有效拍点，请换一种方式或手动校正")
    if any(b <= a for a, b in zip(beats, beats[1:])):
        raise ValueError("模型返回的拍点顺序有误")
    if any(t not in beats for t in downbeats) or any(b <= a for a, b in zip(downbeats, downbeats[1:])):
        raise ValueError("模型返回的小节第一拍无效")
    intervals = [b - a for a, b in zip(beats, beats[1:])]
    period = statistics.median(intervals)
    # Framewise predictions are quantized to 20 ms. Average over 16 beats
    # before summarizing tempo, rather than displaying that quantization as BPM.
    window = min(16, len(beats) - 1)
    smooth_period = statistics.median((beats[i + window] - beats[i]) / window for i in range(len(beats) - window))
    bpm = 60 / smooth_period
    if not 30 <= bpm <= 300:
        raise ValueError("模型速度超出 30–300 BPM 范围，请换一种分析方式")
    return {
        "bpm": round(bpm, 4), "offset": downbeats[0] if downbeats else beats[0],
        "beats": beats, "downbeats": downbeats, "confidence": None,
        "intervalMedian": period,
        "intervalMad": statistics.median(abs(v - period) for v in intervals),
        "duration": duration,
    }


def read_cached(path, audio_hash, weights_hash, model):
    try:
        result = json.loads(Path(path).read_text(encoding='utf-8'))
        if not isinstance(result, dict):
            return None
        if result.get("audioSha256") != audio_hash or result.get("weightsSha256") != weights_hash or result.get("engine") != model:
            return None
        result.update(summarize(result["beats"], result["downbeats"], result["duration"]))
        return result
    except (ValueError, KeyError, TypeError, OSError):
        return None


def load_estimator(model, weights):
    import torch
    from beat_this.inference import Audio2Beats
    global _THREADS_CONFIGURED
    if not _THREADS_CONFIGURED:
        torch.set_num_threads(4)
        torch.set_num_interop_threads(1)
        _THREADS_CONFIGURED = True
    checkpoint = Path(weights) / f"{MODELS[model]}.ckpt"
    if not checkpoint.is_file():
        raise ValueError("本地模型尚未安装，请运行 scripts/setup-analysis")
    return Audio2Beats(checkpoint_path=str(checkpoint), device="cpu", dbn=False)


def infer(source, model, weights, cache, estimator=None):
    start = time.perf_counter()
    source = Path(source).resolve(strict=True)
    checkpoint = Path(weights) / f"{MODELS[model]}.ckpt"
    if not checkpoint.is_file():
        raise ValueError("本地模型尚未安装，请运行 scripts/setup-analysis")
    audio_hash, weights_hash = digest(source), digest(checkpoint)
    if weights_hash != WEIGHT_HASHES[model]:
        raise ValueError("模型文件校验失败，请重新运行 scripts/setup-analysis")
    key = cache_key(audio_hash, MODELS[model], weights_hash)
    destination = Path(cache) / f"{key}.json"
    if destination.is_file():
        result = read_cached(destination, audio_hash, weights_hash, model)
        if result is not None:
            result["cached"] = True
            result["requestSeconds"] = time.perf_counter() - start
            return result
    import soundfile as sf
    import numpy as np
    signal, sample_rate = sf.read(source, dtype="float32", always_2d=True)
    duration = len(signal) / sample_rate
    if duration < 3 or duration > 1200 or signal.shape[1] > 2:
        raise ValueError("模型支持 3 秒到 20 分钟的单声道或双声道音频")
    if not np.isfinite(signal).all() or np.max(np.abs(signal)) < 1e-5:
        raise ValueError("音频没有足够的有效声音用于模型分析")
    load_start = time.perf_counter()
    if estimator is None:
        estimator = load_estimator(model, weights)
    loaded = time.perf_counter()
    beats, downbeats = estimator(signal.mean(axis=1), sample_rate)
    finished = time.perf_counter()
    result = summarize(beats.tolist(), downbeats.tolist(), duration)
    result.update({"engine": model, "checkpoint": MODELS[model], "protocol": PROTOCOL,
                   "cached": False, "loadSeconds": loaded - load_start,
                   "inferenceSeconds": finished - loaded, "requestSeconds": finished - start,
                   "audioSha256": audio_hash, "weightsSha256": weights_hash})
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(f".{os.getpid()}.tmp")
    temporary.write_text(json.dumps(result, allow_nan=False),encoding='utf-8')
    temporary.replace(destination)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True)
    parser.add_argument("--model", choices=MODELS, required=True)
    parser.add_argument("--weights", required=True)
    parser.add_argument("--cache", required=True)
    args = parser.parse_args()
    try:
        result = infer(args.source, args.model, args.weights, args.cache)
        print(json.dumps(result, allow_nan=False))
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
