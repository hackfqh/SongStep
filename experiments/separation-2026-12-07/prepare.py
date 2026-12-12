"""Throwaway, read-only source preparation for the approved separation spike."""
from pathlib import Path
import hashlib
import json
import os
import platform
import subprocess
import soundfile as sf

DEST = Path(__file__).resolve().parent
SOURCE = Path(os.environ.get('RAP_SEPARATION_CORPUS',str(Path.home()/'Music')))
START, SECONDS = 20, 30
original = next(p for p in SOURCE.glob('*.mp3') if 'Way' in p.name)
references = next(p for p in SOURCE.iterdir() if p.is_dir() and 'Way' in p.name)
files = {'original': original,
         'existing-backing': next(references.glob('*伴奏.wav')),
         'existing-vocal': next(references.glob('*人声.wav'))}
records = {}
for label, path in files.items():
    with sf.SoundFile(path) as stream:
        stream.seek(START * stream.samplerate)
        audio = stream.read(SECONDS * stream.samplerate, dtype='float32', always_2d=True)
        sample_rate = stream.samplerate
    target = DEST / (label + '.wav')
    sf.write(target, audio, sample_rate, subtype='FLOAT')
    records[label] = {'source': str(path), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                      'clip': target.name, 'frames': len(audio), 'sample_rate': sample_rate}
metadata = {'start_seconds': START, 'duration_seconds': SECONDS,
            'hardware': platform.machine(), 'sources': records,
            'comparison_note': 'Existing extracted stems are listening references, not ground truth.'}
try:
    metadata['memory_bytes'] = int(subprocess.check_output(['sysctl', '-n', 'hw.memsize']))
except (OSError, subprocess.CalledProcessError):
    pass
(DEST / 'inputs.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(metadata, ensure_ascii=False, indent=2))
