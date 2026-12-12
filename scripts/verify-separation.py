"""Real model download + CPU inference acceptance; run with separation Python.

Defaults to isolated workspace data. --runtime verifies a packaged runtime instead
of the development worker. No user projects, audio or model caches are changed.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[1]

def runtime_python(runtime):
    """Match the packaged interpreter layout used by runtime_bundle.py."""
    relative = 'python/python.exe' if sys.platform == 'win32' else 'python/bin/python3.11'
    return runtime / relative

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--runtime', type=Path)
    parser.add_argument('--models', type=Path)
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--work', type=Path, default=ROOT/'.nsh/separation-acceptance')
    args = parser.parse_args()
    work = args.work.resolve(); work.mkdir(parents=True, exist_ok=True)
    runtime = args.runtime.resolve() if args.runtime else ROOT/'analysis'
    python = runtime_python(runtime) if args.runtime else Path(sys.executable)
    env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8', PYTHONNOUSERSITE='1', OMP_NUM_THREADS='4', MKL_NUM_THREADS='4')
    if args.runtime: env['PYTHONPATH'] = str(runtime/'site-packages')
    else: env.pop('PYTHONPATH', None)
    if args.offline:
        env.update(HTTP_PROXY='http://127.0.0.1:9',HTTPS_PROXY='http://127.0.0.1:9',ALL_PROXY='http://127.0.0.1:9',NO_PROXY='',HF_HUB_OFFLINE='1')
    weights=args.models.resolve() if args.models else work/'models'
    # Generate a deterministic stereo signal so no third-party audio is needed.
    import numpy as np
    import soundfile as sf
    rate=44100; t=np.arange(rate*2)/rate
    signal=.08*np.sin(2*np.pi*220*t)+.04*np.sin(2*np.pi*440*t)*(1+np.sin(2*np.pi*3*t))/2
    source=work/'测试音频 stereo.wav'
    sf.write(source,np.column_stack((signal,signal*.9)),rate,subtype='FLOAT')
    manifest=json.loads((runtime/'separation-models.json').read_text(encoding='utf-8'))
    reports=[]
    for engine, info in manifest.items():
        job=work/engine; job.mkdir(exist_ok=True)
        output=job/'output';output.mkdir(exist_ok=True)
        request=dict(source=str(source),engine=engine,weights=str(weights),outputRoot=str(output),stage=str(output/'.stage'),status=str(job/'status.json'),result=str(job/'result.json'))
        input_path=job/'input.json';input_path.write_text(json.dumps(request,ensure_ascii=False),encoding='utf-8')
        stopping=threading.Event(); observed=[]
        def poll():
            while not stopping.wait(.003):
                try:
                    # Deliberately use ordinary Windows opens (deny-delete) to
                    # exercise the Python retry path, more often than the UI.
                    with (job/'status.json').open(encoding='utf-8') as stream:
                        state=json.load(stream)
                    if not observed or state['phase']!=observed[-1]:
                        observed.append(state['phase']);print(engine,state['phase'],state['message'],flush=True)
                except (OSError,ValueError): pass
        thread=threading.Thread(target=poll,daemon=True);thread.start()
        started=time.monotonic()
        try:
            with (job/'worker.log').open('w',encoding='utf-8') as log:
                run=subprocess.run([str(python),str(runtime/'separate_worker.py'),'--input',str(input_path)],env=env,cwd=work,stdout=log,stderr=subprocess.STDOUT,timeout=3600)
            if run.returncode:
                raise RuntimeError(f'{engine} failed: '+(job/'worker.log').read_text(encoding='utf-8')[-6000:])
        finally:
            stopping.set();thread.join()
        result=json.loads((job/'result.json').read_text(encoding='utf-8'))
        for name,record in info['files'].items():
            path=weights/name
            assert path.stat().st_size==record['size']
            assert hashlib.sha256(path.read_bytes()).hexdigest()==record['sha256']
        for name,record in result['files'].items():
            path=Path(result['directory'])/name; samples,sr=sf.read(path,always_2d=True)
            assert samples.shape==(rate*2,2) and sr==rate and np.isfinite(samples).all()
            assert path.stat().st_size==record['size']
            assert hashlib.sha256(path.read_bytes()).hexdigest()==record['sha256']
        reports.append(dict(engine=engine,seconds=round(time.monotonic()-started,2),phases=observed,result=result))
        print(engine,'download, hashes and stereo stem inference OK',flush=True)
    (work/'report.json').write_text(json.dumps(reports,ensure_ascii=False,indent=2),encoding='utf-8')
    print('Acceptance report:',work/'report.json',flush=True)

if __name__=='__main__': main()
