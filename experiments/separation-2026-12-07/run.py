"""Single-process-per-model experiment; never imported by the product."""
import argparse
import hashlib
import importlib.metadata
import json
import logging
import os
from pathlib import Path
import resource
import threading
import time

parser = argparse.ArgumentParser()
parser.add_argument('model', choices=['melband', 'bsroformer'])
parser.add_argument('--download-only', action='store_true')
args = parser.parse_args()
ROOT = Path(__file__).resolve().parents[2]
DEST = Path(__file__).resolve().parent
CACHE = ROOT / '.tools/separate-models'
CACHE.mkdir(exist_ok=True)
os.environ.setdefault('NUMBA_CACHE_DIR', str(ROOT / '.tools/separate-cache/numba'))
os.environ.setdefault('MPLCONFIGDIR', str(ROOT / '.tools/separate-cache/matplotlib'))
os.environ.setdefault('HF_HOME', str(ROOT / '.tools/separate-cache/huggingface'))

started = time.perf_counter()
import numpy as np
import soundfile as sf
import torch
from audio_separator.separator import Separator

class ArrayOnlySeparator(Separator):
    def check_ffmpeg_installed(self):
        # Upstream unconditionally checks its file export dependency. This spike
        # exclusively uses separate_numpy plus SoundFile, never pydub export.
        self.logger.info('Array-only experiment: SoundFile handles WAV I/O; FFmpeg file export is unused.')

models = {'melband': 'vocals_mel_band_roformer.ckpt',
          'bsroformer': 'model_bs_roformer_ep_317_sdr_12.9755.ckpt'}
target = DEST / args.model
target.mkdir(exist_ok=True)
separator = ArrayOnlySeparator(log_level=logging.INFO, model_file_dir=str(CACHE),
                      output_dir=str(target), output_format='WAV',
                      normalization_threshold=1.0, amplification_threshold=0.0,
                      use_native_fp16=True,
                      mdxc_params={'segment_size': 801, 'override_model_segment_size': True,
                                   'batch_size': 1, 'overlap': 2, 'pitch_shift': 0})
if args.download_only:
    separator.download_model_files(models[args.model])
    print('DOWNLOAD_COMPLETE', args.model, flush=True)
    raise SystemExit(0)

stats = {'peak_mps_allocated_bytes': 0, 'peak_mps_driver_bytes': 0}
stop = threading.Event()
def monitor():
    while not stop.wait(0.25):
        if torch.backends.mps.is_available():
            for key, fn in [('peak_mps_allocated_bytes', torch.mps.current_allocated_memory),
                            ('peak_mps_driver_bytes', torch.mps.driver_allocated_memory)]:
                try:
                    stats[key] = max(stats[key], fn())
                except RuntimeError:
                    pass
thread = threading.Thread(target=monitor, daemon=True)
thread.start()
try:
    loading = time.perf_counter()
    separator.load_model(model_filename=models[args.model])
    load_seconds = time.perf_counter() - loading
    audio, sample_rate = sf.read(DEST / 'original.wav', dtype='float32', always_2d=True)
    # Fixed, shared headroom prevents upstream input/per-stem peak normalization
    # from changing the balance. Float WAV preserves restored overshoots.
    input_gain = 0.5
    if separator.torch_device.type == 'mps': torch.mps.synchronize()
    infer_started = time.perf_counter()
    raw_stems = separator.separate_numpy(audio * input_gain, sample_rate=sample_rate)
    if separator.torch_device.type == 'mps': torch.mps.synchronize()
    infer_seconds = time.perf_counter() - infer_started
    if any(np.max(np.abs(stem)) >= 0.99999 for stem in raw_stems.values()):
        raise RuntimeError('Insufficient headroom: per-stem normalization may have occurred')
    stems = {name: samples / input_gain for name, samples in raw_stems.items()}
    stem_metrics = {}
    for label, samples in stems.items():
        if samples.shape != audio.shape or not np.isfinite(samples).all():
            raise RuntimeError(f'Invalid stem {label}: {samples.shape} vs {audio.shape}')
        name = 'vocal' if label.lower() == 'vocals' else 'backing'
        sf.write(target / (name + '.wav'), samples, separator.sample_rate, subtype='FLOAT')
        stem_metrics[name] = {'reported_stem': label, 'frames': len(samples),
                              'channels': samples.shape[1],
                              'peak': float(np.max(np.abs(samples))),
                              'rms': float(np.sqrt(np.mean(samples.astype(np.float64) ** 2)))}
    summed = sum(stems.values())
    residual = audio - summed
    result = {'model': args.model, 'checkpoint': models[args.model],
              'checkpoint_sha256': hashlib.sha256((CACHE / models[args.model]).read_bytes()).hexdigest(),
              'device': str(separator.torch_device), 'precision': separator.effective_precision,
              'settings': {'segment_size': 801, 'chunk_seconds': 8, 'batch_size': 1, 'overlap': 2,
                           'shared_input_gain': input_gain, 'shared_output_gain': 1 / input_gain,
                           'normalization_threshold': 1.0, 'amplification_threshold': 0.0},
              'versions': {n: importlib.metadata.version(n) for n in ['audio-separator', 'torch', 'numpy', 'soundfile']},
              'sample_rate': separator.sample_rate, 'duration_seconds': len(audio) / sample_rate,
              'load_seconds_excluding_download': load_seconds,
              'first_inference_seconds': infer_seconds,
              'inference_realtime_factor': infer_seconds / (len(audio) / sample_rate),
              'total_process_seconds': time.perf_counter() - started,
              'peak_process_rss_bytes': resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
              **stats, 'stems': stem_metrics,
              'reconstruction_rms': float(np.sqrt(np.mean(residual.astype(np.float64) ** 2))),
              'note': 'RSS and MPS memory overlap on unified memory: do not add them. Reconstruction error is not a quality score. First inference includes cold-start kernels; downloads were performed separately.'}
    (target / 'metrics.json').write_text(json.dumps(result, indent=2) + '\n')
    print('RESULT', json.dumps(result), flush=True)
finally:
    stop.set()
    thread.join(timeout=2)
