"""Download pinned public research weights to ignored local directory."""
from pathlib import Path
import urllib.request, hashlib, concurrent.futures, json
ROOT=Path(__file__).resolve().parents[2]
DEST=ROOT/'.tools/align-models'
DEST.mkdir(exist_ok=True)
REV='99ccb2737be22b8bb50dcfcc39ad4d567fb90cfd'
REPO='jonatasgrosman/wav2vec2-large-xlsr-53-chinese-zh-cn'
# Read official URL from the installed OpenAI package instead of duplicating it.
import whisper
WHISPER=whisper._MODELS['base']
items=[('base.pt',WHISPER)]+[(f'ctc-zh/{n}',f'https://huggingface.co/{REPO}/resolve/{REV}/{n}?download=true') for n in ['config.json','preprocessor_config.json','pytorch_model.bin','special_tokens_map.json','vocab.json','README.md']]
def get(item):
 name,url=item;path=DEST/name;path.parent.mkdir(exist_ok=True)
 if not path.exists():
  tmp=path.with_suffix(path.suffix+'.download')
  print('Downloading',name,flush=True)
  with urllib.request.urlopen(url,timeout=60) as response,tmp.open('wb') as target:
   while chunk:=response.read(1024*1024):target.write(chunk)
  tmp.replace(path)
 digest=hashlib.sha256(path.read_bytes()).hexdigest()
 if name=='base.pt' and digest!=url.split('/')[-2]:raise ValueError('Whisper hash mismatch')
 print('Ready',name,path.stat().st_size,flush=True)
 return name,{'sha256':digest,'bytes':path.stat().st_size,'url':url}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 manifest=dict(pool.map(get,items))
(DEST/'manifest.json').write_text(json.dumps(manifest,indent=2))
