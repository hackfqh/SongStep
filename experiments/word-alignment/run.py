"""Compare two real alignment engines on bounded, known lyric lines (no transcription)."""
from pathlib import Path
import os,json,time,re,sys
ROOT=Path(__file__).resolve().parents[2]
os.environ.setdefault('HF_HOME',str(ROOT/'.tools/hf-cache'))
os.environ.setdefault('NLTK_DATA',str(ROOT/'.tools/nltk-data'))
os.environ.setdefault('NUMBA_CACHE_DIR',str(ROOT/'.tools/numba-cache'))
import numpy as np,soundfile as sf,soxr,torch
sys.path.insert(0,str(ROOT/'analysis'))
torch.set_num_threads(4);torch.set_num_interop_threads(1)
CORPUS=Path(os.environ.get('RAP_WORD_CORPUS',str(Path.home()/'Music')))
OUTPUT=ROOT/'.nsh/word-experiment';OUTPUT.mkdir(exist_ok=True)

def lines(path):
 result=[]
 for raw in path.read_text(encoding='utf-8-sig').splitlines():
  stamps=re.findall(r'\[(\d+):(\d+(?:\.\d+)?)\]',raw)
  text=re.sub(r'\[[^\]]*\]','',raw).strip()
  if stamps and text:
   for m,s in stamps:result.append({'start':int(m)*60+float(s),'text':text})
 result.sort(key=lambda l:l['start'])
 for i,l in enumerate(result):l['end']=result[i+1]['start'] if i+1<len(result) else l['start']+8
 return result

def fixtures():
 for title,indices in [('On The Way',[0,2,7]),('随心所欲',[0,1,4])]:
  vocal=next(p for p in CORPUS.rglob('*_去和声人声.wav') if p.stem.startswith(title))
  lyric=next(p for p in CORPUS.glob('*.lrc') if title.replace(' ','').casefold() in p.stem.replace('\u00a0','').replace(' ','').casefold())
  ls=lines(lyric)
  with sf.SoundFile(vocal) as stream:
   for i in indices:
    l=ls[i];start=max(0,l['start']-0.6);end=min(len(stream)/stream.samplerate,l['end']+0.2)
    stream.seek(round(start*stream.samplerate));audio=stream.read(round((end-start)*stream.samplerate),dtype='float32',always_2d=True).mean(axis=1)
    yield title,i,l,start,soxr.resample(audio,stream.samplerate,16000).astype('float32')

def main(engine):
 start=time.perf_counter()
 if engine=='stable':
  import stable_whisper
  model=stable_whisper.load_model(str(ROOT/'.tools/align-models/base.pt'),device='cpu')
 else:
  import whisperx,nltk
  for name in ['punkt','punkt_tab']:
   
   if not (Path(os.environ['NLTK_DATA'])/'tokenizers'/name).exists():
    raise RuntimeError('Install official NLTK '+name+' data first')
  model,metadata=whisperx.load_align_model('zh','cpu',model_name=str(ROOT/'.tools/align-models/ctc-zh'))
 load=time.perf_counter()-start
 results=[]
 for title,i,l,offset,audio in fixtures():
  t=time.perf_counter();error=None;units=[]
  try:
   if engine=='stable':
    r=model.align(audio,l['text'],language='zh',regroup=False,original_split=True,suppress_silence=False,verbose=False)
    raw=r.to_dict()
    for s in raw['segments']:
     units.extend({'text':w['word'],'start':w['start']+offset,'end':w['end']+offset,'score':w.get('probability')} for w in s['words'])
   else:
    raw=whisperx.align([{'start':0,'end':len(audio)/16000,'text':l['text']}],model,metadata,audio,'cpu',return_char_alignments=True)
    for s in raw['segments']:
     for c in s.get('chars',[]):
      units.append({'text':c['char'],'start':c.get('start',None)+offset if c.get('start') is not None else None,'end':c.get('end',None)+offset if c.get('end') is not None else None,'score':c.get('score')})
  except Exception as e:error=str(e)
  valid=[u for u in units if u['start'] is not None and u['end'] is not None and u['end']>u['start']]
  row={'song':title,'lineIndex':i,'input':l,'engine':engine,'seconds':round(time.perf_counter()-t,3),'clipDuration':len(audio)/16000,'units':units,'positiveUnits':len(valid),'zeroOrMissing':len(units)-len(valid),'error':error}
  results.append(row);print(json.dumps({k:v for k,v in row.items() if k not in ['units','input']},ensure_ascii=False),flush=True)
 (OUTPUT/f'{engine}.json').write_text(json.dumps({'loadSeconds':load,'results':results},ensure_ascii=False,indent=2))
if __name__=='__main__':main(sys.argv[1])
