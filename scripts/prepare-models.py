"""Shared verified weight preparation for either build host (run at project root)."""
import sys

def beat():
 from pathlib import Path
 import hashlib
 import urllib.request
 Path(".tools/beat-models").mkdir(parents=True,exist_ok=True)
 hashes = {'small0': '6074be2c4d490c5f6101fcc374a1ec72ae93456e23bb6019783b849f5dc7d47b',
           'final0': '8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331'}
 for name, expected in hashes.items():
     path = Path('.tools/beat-models') / (name + '.ckpt')
     if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected: continue
     temp = path.with_suffix('.download')
     print('Downloading official model', name, flush=True)
     urllib.request.urlretrieve('https://cloud.cp.jku.at/public.php/dav/files/7ik4RrBKTS273gp/' + name + '.ckpt', temp)
     if hashlib.sha256(temp.read_bytes()).hexdigest() != expected:
         raise RuntimeError('Checkpoint checksum mismatch: ' + name)
     temp.replace(path)

def align():
 from pathlib import Path
 import urllib.request,json,hashlib,zipfile,io,shutil
 root=Path.cwd();dest=root/'.tools/align-models';manifest=json.loads((root/'analysis/alignment-models.json').read_text(encoding='utf-8'))
 for name,info in manifest.items():
  path=dest/name;path.parent.mkdir(parents=True,exist_ok=True)
  if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest()==info['sha256']:continue
  print('Downloading alignment model:',name,flush=True)
  temp=path.with_suffix(path.suffix+'.download')
  with urllib.request.urlopen(info['url'],timeout=90) as response,temp.open('wb') as stream:shutil.copyfileobj(response,stream)
  if hashlib.sha256(temp.read_bytes()).hexdigest()!=info['sha256']:raise RuntimeError('Weight hash mismatch: '+name)
  temp.replace(path)
 shutil.copy2(root/'analysis/alignment-models.json',dest/'manifest.json')
 # Fixed official package, hash supplied by setup script (never downloaded by app).
 url='https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/tokenizers/punkt_tab.zip'
 data=urllib.request.urlopen(url,timeout=60).read()
 expected='e57f64187974277726a3417ca6f181ec5403676c717672eef6a748a7b20e0106'
 if hashlib.sha256(data).hexdigest()!=expected:raise RuntimeError('NLTK data hash mismatch')
 folder=root/'.tools/nltk-data/tokenizers';folder.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(io.BytesIO(data)) as archive:
  for entry in archive.infolist():
   if not (folder/entry.filename).resolve().is_relative_to(folder.resolve()):raise RuntimeError('Unsafe data archive')
  archive.extractall(folder)

if __name__=="__main__":
 {"beat":beat,"align":align}[sys.argv[1]]()
