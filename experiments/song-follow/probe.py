"""Read-only corpus experiment; writes metrics, never copies source audio/lyrics."""
from pathlib import Path
import json
import os
import re
import numpy as np
import soundfile as sf

ROOT = Path(os.environ.get('RAP_SONG_CORPUS',str(Path.home()/'Music')))

def norm(value):
    return ''.join(c for c in value.casefold() if c.isalnum())

def lag_score(a, b, max_lag):
    a, b = a.astype(np.float64), b.astype(np.float64)
    a -= a.mean(); b -= b.mean()
    n = len(a)
    fft_len = 1 << (2*n - 1).bit_length()
    corr = np.fft.irfft(np.fft.rfft(b, fft_len) * np.conj(np.fft.rfft(a, fft_len)), fft_len)
    lags = np.arange(-max_lag, max_lag + 1)
    values = corr[lags % fft_len] / max(1e-12, np.linalg.norm(a)*np.linalg.norm(b))
    i = int(np.argmax(values))
    return float(lags[i]), float(values[i])

results = []
for vocal in sorted(ROOT.rglob('*_去和声人声.wav')):
    title = vocal.stem.removesuffix('_去和声人声')
    backing = vocal.with_name(title + '_带和声伴奏.wav')
    original = next((p for p in ROOT.glob('*.mp3') if norm(p.stem.split(' - ')[-1]) == norm(title)), None)
    lyric = next((p for p in ROOT.glob('*.lrc') if norm(p.stem.split(' - ')[-1]) == norm(title)), None)
    info = sf.info(vocal)
    row = {'title': title, 'seconds': info.duration, 'stemDurationDifference': sf.info(backing).duration-info.duration,
           'originalMp3': bool(original), 'localLrc': bool(lyric)}
    if lyric:
        lines = []
        for line in lyric.read_text(encoding='utf-8-sig').splitlines():
            stamps = re.findall(r'\[(\d+):(\d+(?:\.\d+)?)\]',line)
            content = re.sub(r'\[[^\]]*\]', '',line).strip()
            if content:
                lines.extend((int(m)*60+float(s),content) for m,s in stamps)
        row['timedLines'] = len(lines)
        row['outOfRangeLines'] = sum(t>=info.duration for t,_ in lines)
    if original:
        sr = info.samplerate
        checks = []
        for fraction in (.1,.5,.85):
            start = int(info.duration*fraction*sr)
            n = 8*sr
            raw,_ = sf.read(original,start=start,frames=n,dtype='float32',always_2d=True)
            b,_ = sf.read(backing,start=start,frames=n,dtype='float32',always_2d=True)
            v,_ = sf.read(vocal,start=start,frames=n,dtype='float32',always_2d=True)
            length=min(len(raw),len(b),len(v))
            lag,score=lag_score(raw[:length].mean(axis=1)[::4], (b[:length]+v[:length]).mean(axis=1)[::4], sr//4)
            checks.append({'atSeconds':round(start/sr,2),'lagMs':round(lag/(sr/4)*1000,3),'correlation':round(score,4)})
        row['recombinedStemChecks'] = checks
    results.append(row)
output=Path(__file__).with_name('metrics.json')
output.write_text(json.dumps(results,ensure_ascii=False,indent=2))
print(output.read_text())
