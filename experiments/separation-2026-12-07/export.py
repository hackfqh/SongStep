"""Collect actual results and create listening projects for the existing app."""
from pathlib import Path
import copy
import hashlib
import json
import re
import soundfile as sf

DEST = Path(__file__).resolve().parent
ROOT = DEST.parents[1]
inputs = json.loads((DEST / 'inputs.json').read_text())
for info in inputs['sources'].values():
    if hashlib.sha256(Path(info['source']).read_bytes()).hexdigest() != info['sha256']:
        raise RuntimeError('Source file changed: ' + info['source'])
original = Path(inputs['sources']['original']['source'])
events = []
for raw in original.with_suffix('.lrc').read_text().splitlines():
    m = re.match(r'\[(\d+):(\d+(?:\.\d+)?)\](.*)', raw)
    if m:
        events.append((int(m[1]) * 60 + float(m[2]), m[3].strip()))
lyrics = []
start, duration = inputs['start_seconds'], inputs['duration_seconds']
for (t, text), (end, _) in zip(events, events[1:]):
    if start <= t < start + duration and text:
        lyrics.append({'start': round(t - start, 3), 'end': round(min(end - start, duration), 3),
                       'text': text, 'confirmed': False})
base = json.loads((ROOT / 'tests/fixtures/mix-practice.rapbeat').read_text())
base.update({'duration': duration, 'bpm': 91, 'offset': 0, 'loopStart': 0,
             'loopEnd': duration, 'loopEnabled': False, 'markers': [],
             'mix': {'enabled': True, 'backingVolume': 0.8, 'vocalVolume': 0.25,
                     'backingMuted': False, 'vocalMuted': False}})
summary = {'inputs': inputs, 'results': {}, 'projects': []}
for name, label in [('melband', 'Mel-Band RoFormer'), ('bsroformer', 'BS-RoFormer'), ('existing', '已有提取结果')]:
    project = copy.deepcopy(base)
    backing = f'{name}/backing.wav' if name != 'existing' else 'existing-backing.wav'
    vocal = f'{name}/vocal.wav' if name != 'existing' else 'existing-vocal.wav'
    if not (DEST / backing).is_file() or not (DEST / vocal).is_file():
        raise RuntimeError('Missing output: ' + name)
    for f in [backing, vocal]:
        info = sf.info(DEST / f)
        if info.frames != 1323000 or info.samplerate != 44100 or info.channels != 2:
            raise RuntimeError('Output timing mismatch: ' + f)
    project['source'] = backing
    project['song'] = {'title': f'分离实验 · {label} · On The Way 00:20–00:50',
                       'artist': '鱼头_killa4nia / KIGGA',
                       'original': {'source': 'original.wav', 'offset': 0},
                       'vocal': {'source': vocal, 'offset': 0},
                       'lines': lyrics, 'draft': '',
                       'lyricsSource': '原曲本地LRC截取；未重新校准；最后一句可能截断'}
    filename = f'试听-{label}.rapbeat'
    (DEST / filename).write_text(json.dumps(project, ensure_ascii=False, indent=2) + '\n')
    summary['projects'].append(filename)
    if name != 'existing':
        summary['results'][name] = json.loads((DEST / name / 'metrics.json').read_text())
summary['source_hashes_unchanged'] = True
(DEST / 'results.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(summary, ensure_ascii=False, indent=2))
