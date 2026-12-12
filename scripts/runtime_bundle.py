"""Shared, strict model bundle assembly; Windows uses a standalone Python base."""
from pathlib import Path
import hashlib,json,os,shutil,subprocess,sys,tempfile
BEAT_ASSETS=('worker.py','BEAT_THIS_LICENSE.txt','requirements-lock.txt','align_worker.py','alignment-lock.txt','alignment-models.json','nltk-data-manifest.json','WHISPER_LICENSE.txt','STABLE_TS_LICENSE.txt','WHISPERX_LICENSE.txt','WAV2VEC2_LICENSE.txt')
SEPARATION_ASSETS=('separate_worker.py','parent_guard.py','separation-lock.txt','separation-models.json','SEPARATION_LICENSES.md')
ASSETS=(*BEAT_ASSETS,*SEPARATION_ASSETS,'NCM_FORMAT_NOTICE.md')
BEAT_HASHES={'small0':'6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b','final0':'8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331'}
def digest(path):
 h=hashlib.sha256()
 with path.open('rb') as stream:
  for block in iter(lambda:stream.read(1024*1024),b''):h.update(block)
 return h.hexdigest()
def validate_models(source):
 source=Path(source)
 def check(path,expected):
  if not path.is_file() or digest(path)!=expected:raise RuntimeError(f'model/data checksum failed: {path}')
 for name,expected in BEAT_HASHES.items():check(source/'.tools/beat-models'/f'{name}.ckpt',expected)
 manifest_path=source/'analysis/alignment-models.json';manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
 copied=source/'.tools/align-models/manifest.json'
 if not copied.is_file() or json.loads(copied.read_text(encoding='utf-8'))!=manifest:raise RuntimeError('alignment model manifest missing or inconsistent')
 for name,info in manifest.items():check(source/'.tools/align-models'/name,info['sha256'])
 nltk=json.loads((source/'analysis/nltk-data-manifest.json').read_text(encoding='utf-8'))
 for name,expected in nltk.items():check(source/'.tools/nltk-data/tokenizers/punkt_tab'/name,expected)
def copy_file(source,target):
 if sys.platform=='darwin':
  try:subprocess.run(['/bin/cp','-c','-p',str(source),str(target)],check=True,capture_output=True);return str(target)
  except subprocess.CalledProcessError:pass
 return shutil.copy2(source,target)
def copy_tree(source,target):
 return shutil.copytree(source,target,copy_function=copy_file,symlinks=sys.platform!='win32',ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
def site_path(source,name,system):return source/'.tools'/f'{name}-python'/('Lib/site-packages' if system=='windows' else 'lib/python3.11/site-packages')
def assemble(source,app,system,base):
 source,app,base=map(Path,(source,app,base))
 resources=app/('resources' if system=='windows' else 'Contents/Resources');resources.mkdir(parents=True,exist_ok=True)
 if system=='windows' and (not (base/'python.exe').is_file() or (base/'pyvenv.cfg').exists()):raise RuntimeError('Windows runtime requires standalone Python base, not a venv launcher')
 validate_models(source)
 # Fail before replacing existing runtimes when required inputs are absent.
 for path in [*(source/'analysis'/n for n in ASSETS),*(site_path(source,n,system) for n in ('beat','align','separate')),*(source/'.tools'/n for n in ('beat-models','align-models','nltk-data/tokenizers/punkt_tab')),source/'analysis/separation-configs']:
  if not path.exists():raise FileNotFoundError(path)
 for name,assets in [('beat-runtime',BEAT_ASSETS),('separation-runtime',SEPARATION_ASSETS)]:
  root=resources/name
  if root.exists():shutil.rmtree(root)
  root.mkdir();copy_tree(base,root/'python')
  copy_tree(site_path(source,'beat' if name=='beat-runtime' else 'separate',system),root/'site-packages')
  for asset in assets:shutil.copy2(source/'analysis'/asset,root/asset)
  if name=='beat-runtime':
   for item in site_path(source,'align',system).iterdir():
    if item.name in ('__pycache__','_virtualenv.pth','_virtualenv.py') or (root/'site-packages'/item.name).exists():continue
    if item.is_dir():copy_tree(item,root/'site-packages'/item.name)
    else:shutil.copy2(item,root/'site-packages'/item.name)
   copy_tree(source/'.tools/beat-models',root/'models');copy_tree(source/'.tools/align-models',root/'alignment-models');copy_tree(source/'.tools/nltk-data/tokenizers/punkt_tab',root/'nltk-data/tokenizers/punkt_tab')
  else:copy_tree(source/'analysis/separation-configs',root/'separation-configs')
 shutil.copy2(source/'analysis/NCM_FORMAT_NOTICE.md',resources/'NCM_FORMAT_NOTICE.md')
 return resources

def smoke(app,system):
 resources=Path(app)/('resources' if system=='windows' else 'Contents/Resources');reports={}
 # Outside source cwd: PYTHONPATH contains only this package, never dev environments.
 with tempfile.TemporaryDirectory(prefix='rap-bundle-smoke-') as cwd:
  for name,modules in [('beat-runtime',['torch','soundfile','stable_whisper','whisperx']),('separation-runtime',['torch','audio_separator','soundfile'])]:
   root=(resources/name).resolve();python=root/('python/python.exe' if system=='windows' else 'python/bin/python3.11')
   env=dict(os.environ,PYTHONPATH=str(root/'site-packages'),PYTHONNOUSERSITE='1',PYTHONDONTWRITEBYTECODE='1',PYTHONUTF8='1',PYTHONIOENCODING='utf-8');env.pop('PYTHONHOME',None)
   code='import importlib,json;from pathlib import Path;root=Path('+repr(str(root))+');mods='+repr(modules)+';found={m:importlib.import_module(m).__file__ for m in mods};assert all(Path(p).resolve().is_relative_to(root) for p in found.values()),found;print(json.dumps(found))'
   run=subprocess.run([str(python),'-c',code],cwd=cwd,env=env,capture_output=True,text=True,encoding='utf-8')
   if run.returncode:raise RuntimeError(f'{name} import smoke failed:\n{run.stdout}\n{run.stderr}')
   reports[name]=json.loads(run.stdout)
 return reports

def native_smoke(exe):
 # Publish only after the final executable exercises native route + packaged models.
 with tempfile.TemporaryDirectory(prefix='rap-native-smoke-') as folder:
  root=Path(folder);report=root/'report.json'
  env=dict(os.environ,RAP_PACKAGE_SMOKE=str(report),RAP_DRAFT_DIR=str(root/'drafts'),RAP_SETTINGS_DIR=str(root/'settings'))
  run=subprocess.run([str(Path(exe).resolve())],cwd=folder,env=env,capture_output=True,timeout=240)
  if run.returncode or not report.is_file():raise RuntimeError('packaged native smoke failed: '+run.stderr.decode('utf-8',errors='replace'))
  data=json.loads(report.read_text(encoding='utf-8'))
  if not data.get('ok') or any(not r.get('site') for r in data.get('runtimes',[])):raise RuntimeError(f'packaged native runtime invalid: {data}')
  return data

def main():
 import argparse
 parser=argparse.ArgumentParser();parser.add_argument('--app',required=True,type=Path);parser.add_argument('--system',choices=['macos','windows'],required=True);parser.add_argument('--base',type=Path);parser.add_argument('--smoke-only',action='store_true');parser.add_argument('--native-exe',type=Path);args=parser.parse_args()
 if not args.smoke_only:assemble(Path(__file__).resolve().parents[1],args.app,args.system,args.base or Path(sys.base_prefix))
 report={'python':smoke(args.app,args.system)}
 if args.native_exe:report['native']=native_smoke(args.native_exe)
 print(json.dumps(report,ensure_ascii=False,indent=2))
if __name__=='__main__':main()
