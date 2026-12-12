"""Offline known-text alignment, bounded by existing lyric lines. Never transcribes.

Only accepts complete model timings; failed lines remain at sentence level.
WhisperX alignment-only and stable-ts are loaded lazily. Stdout is JSON only.
"""
import argparse
import contextlib
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
import time

PROTOCOL='rap-words-v2'
MANIFEST_SHA='cf3e5359c108d0d1ab8faeaf05ceb5b578022b47d816ec64b54e3b0ebf3d9efd'
ENGINES=('auto','chinese','multilingual')

def finite(value):
    return isinstance(value,(float,int)) and not isinstance(value,bool) and math.isfinite(value)

def is_label(text):
    value=text.strip()
    return bool(re.match(r'^(verse|chorus|hook|intro|outro|bridge|副歌|主歌|间奏|前奏)(?:\s*\d+)?(?:\s*[:：（(【\[]|\s*$)',value,re.I)
                or (value.endswith(('：',':')) and len(value)<40)
                or re.fullmatch(r'[【\[].*[】\]]',value))

def fallback(engine,reason):
    return {'words':None,'alignment':{'engine':engine,'status':'fallback','reason':reason}}

def normalize(line,units,engine):
    """Map model tokens to exact source text; merged tokens keep one real interval."""
    text=line['text'];positions=[i for i,c in enumerate(text) if not c.isspace()]
    canonical=''.join(text[i] for i in positions)
    cursor=0;spans=[]
    for unit in units:
        token=''.join(c for c in unit.get('text','') if not c.isspace())
        if not token:continue
        if canonical[cursor:cursor+len(token)]!=token:
            return fallback(engine,'模型文字与原歌词不一致，请先检查歌词')
        indices=positions[cursor:cursor+len(token)];cursor+=len(token)
        if not any(text[i].isalnum() for i in indices):continue
        start,end,score=unit.get('start'),unit.get('end'),unit.get('score')
        if not all(finite(v) for v in (start,end,score)) or not 0<=score<=1 or end<=start:
            return fallback(engine,'有字词缺少有效时间，保留句级参考')
        # Do not silently clip a segment that actually belongs to another sentence.
        if start<line['start']-.025 or end>line['end']+.025:
            return fallback(engine,'字词时间超出本句，请校正句首句尾后重试')
        start=max(line['start'],start);end=min(line['end'],end)
        if end<=start or (spans and start<spans[-1]['end']-.001):
            return fallback(engine,'字词区间重叠或顺序异常')
        spans.append({'begin':indices[0],'finish':indices[-1]+1,'start':round(start,6),'end':round(end,6),'score':score,'confirmed':False})
    if cursor!=len(canonical) or not spans:
        return fallback(engine,'未覆盖全部歌词，保留句级参考')
    covered=set()
    for span in spans:covered.update(range(span['begin'],span['finish']))
    if any(c.isalnum() and i not in covered for i,c in enumerate(text)):
        return fallback(engine,'存在未对齐字词，保留句级参考')
    if sum(s['score']<.05 for s in spans)/len(spans)>.25 or sum(s['score'] for s in spans)/len(spans)<.25:
        return fallback(engine,'模型匹配分数偏低，请检查歌词或更换方式')
    # Attach punctuation/spacing to the preceding unit, never assign fake timing.
    words=[]
    for i,span in enumerate(spans):
        begin=0 if i==0 else span['begin']
        finish=spans[i+1]['begin'] if i+1<len(spans) else len(text)
        words.append({k:v for k,v in span.items() if k not in ('begin','finish')})
        words[-1]['text']=text[begin:finish]
    if ''.join(w['text'] for w in words)!=text:return fallback(engine,'歌词覆盖检查失败')
    return {'words':words,'alignment':{'engine':engine,'status':'ready','reason':'自动字词时间，待试听确认；模型分数不等于准确率'}}

def validate_input(data):
    if not isinstance(data,dict) or data.get('engine') not in ENGINES:raise ValueError('未知对齐方式')
    if not isinstance(data.get('source'),str) or not data['source']:raise ValueError('缺少原唱或人声路径')
    if not finite(data.get('offset')) or abs(data['offset'])>5:raise ValueError('音轨偏移无效')
    if not finite(data.get('duration')) or not 0<data['duration']<=1200:raise ValueError('音频时长无效')
    lines=data.get('lines')
    if not isinstance(lines,list) or not 1<=len(lines)<=2000:raise ValueError('请选择已有时间的歌词')
    seen=set()
    for line in lines:
        if not isinstance(line,dict) or not isinstance(line.get('index'),int) or line['index']<0 or line['index'] in seen:raise ValueError('歌词索引无效')
        seen.add(line['index'])
        if not all(finite(line.get(k)) for k in ('start','end')) or not 0<=line['start']<line['end']<=data['duration']:raise ValueError('歌词范围无效')
        if not isinstance(line.get('text'),str) or not line['text'].strip() or len(line['text'])>2000:raise ValueError('歌词文字无效')

def crop_range(line,offset,sample_rate,track_duration):
    start=line['start']+offset;end=line['end']+offset
    if start<0 or end>track_duration+.001 or sample_rate<=0:raise ValueError('本句超出参考音轨，检查音轨偏移')
    return start,min(end,track_duration)

def digest(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def read_cache(path,key):
    try:
        if path.stat().st_size>8_000_000:return None
        value=json.loads(path.read_text(encoding='utf-8'))
        if value.get('key')!=key or not isinstance(value.get('results'),list):return None
        return value
    except (OSError,ValueError,AttributeError):return None

def validate_cached(value,lines):
    try:
        if not isinstance(value,dict) or not isinstance(value.get('results'),list) or len(value['results'])!=len(lines):return False
        for row,line in zip(value['results'],lines):
            if not isinstance(row,dict) or row.get('index')!=line['index']:return False
            a=row.get('alignment')
            if not isinstance(a,dict) or a.get('engine') not in ('chinese','multilingual') or a.get('status') not in ('ready','fallback') or not isinstance(a.get('reason'),str) or len(a['reason'])>2000:return False
            if a['status']=='ready':
                words=row.get('words')
                if not isinstance(words,list) or not 1<=len(words)<=2000:return False
                previous=line['start']
                for w in words:
                    if not isinstance(w,dict) or not isinstance(w.get('text'),str) or w.get('confirmed') is not False:return False
                    if not all(finite(w.get(k)) for k in ('start','end','score')):return False
                    if w['start']<previous or w['end']<=w['start'] or w['end']>line['end'] or not 0<=w['score']<=1:return False
                    previous=w['end']
                if normalize(line,words,a['engine'])['alignment']['status']!='ready':return False
            elif row.get('words') is not None:return False
        return True
    except (TypeError,ValueError,KeyError,AttributeError):return False

def check_nltk(root,manifest):
    for name,expected in manifest.items():
        if not name.startswith('english/'):continue
        path=Path(root)/'tokenizers/punkt_tab'/name
        if not path.is_file() or digest(path)!=expected:raise ValueError('本地分句数据缺失或损坏，请重新安装字词模型')

def local_sentence_data():
    manifest=json.loads(Path(__file__).with_name('nltk-data-manifest.json').read_text(encoding='utf-8'))
    root=Path(os.environ.get('NLTK_DATA',''))
    check_nltk(root,manifest)
    import nltk
    nltk.data.path[:]=[str(root)]
    def offline_only(*args,**kwargs):raise ValueError('分句数据不可用，离线推理不会联网下载')
    nltk.download=offline_only

class Models:
    def __init__(self,weights):self.weights=weights;self.stable=None;self.ctc=None
    def align(self,audio,line,engine):
        if engine=='chinese':
            if re.search(r'[A-Za-z]',line['text']):return fallback(engine,'中文模型不适合英文，请使用多语字词方式')
            local_sentence_data()
            import whisperx
            if self.ctc is None:self.ctc=whisperx.load_align_model('zh','cpu',model_name=str(self.weights/'ctc-zh'),model_cache_only=True)
            model,metadata=self.ctc
            missing=[c for c in line['text'] if c.isalnum() and c.lower() not in metadata['dictionary']]
            if missing:return fallback(engine,'中文模型不认识部分文字，请更正歌词或使用多语方式')
            result=whisperx.align([{'start':0,'end':len(audio)/16000,'text':line['text']}],model,metadata,audio,'cpu',return_char_alignments=True)
            units=[{'text':c['char'],'start':c.get('start'),'end':c.get('end'),'score':c.get('score')} for s in result['segments'] for c in s.get('chars',[])]
        else:
            import stable_whisper
            if self.stable is None:self.stable=stable_whisper.load_model(str(self.weights/'base.pt'),device='cpu')
            result=self.stable.align(audio,line['text'],language='zh',regroup=False,original_split=True,suppress_silence=False,verbose=False)
            units=[{'text':w['word'],'start':w['start'],'end':w['end'],'score':w.get('probability')} for s in result.to_dict()['segments'] for w in s['words']]
        for u in units:
            for k in ('start','end'):
                if finite(u[k]):u[k]+=line['start']
        return normalize(line,units,engine)

def run(data,weights,cache):
    started=time.perf_counter();validate_input(data)
    weights=Path(weights);cache=Path(cache)
    if digest(weights/'manifest.json')!=MANIFEST_SHA:raise ValueError('对齐模型清单校验失败')
    manifest=json.loads((weights/'manifest.json').read_text(encoding='utf-8'))
    for name,info in manifest.items():
        if name not in ('base.pt','ctc-zh/config.json','ctc-zh/preprocessor_config.json','ctc-zh/pytorch_model.bin','ctc-zh/special_tokens_map.json','ctc-zh/vocab.json','ctc-zh/README.md'):raise ValueError('模型清单无效')
        if digest(weights/name)!=info['sha256']:raise ValueError('对齐模型校验失败，请重新安装')
    weight_identity=digest(weights/'manifest.json')
    key=hashlib.sha256((PROTOCOL+digest(data['source'])+weight_identity+json.dumps(data,sort_keys=True,ensure_ascii=False)).encode()).hexdigest()
    destination=cache/(key+'.json');cached=read_cache(destination,key)
    if validate_cached(cached,data['lines']):return {**cached,'cached':True,'elapsedSeconds':time.perf_counter()-started}
    import numpy as np,soundfile as sf,soxr,torch
    torch.set_num_threads(4);torch.set_num_interop_threads(1)
    models=Models(weights);rows=[]
    with sf.SoundFile(data['source']) as source:
        if source.channels not in (1,2) or abs(len(source)/source.samplerate-data['duration'])>.25:raise ValueError('参考音轨与伴奏不是同一时长')
        for line in data['lines']:
            engine=data['engine']
            if engine=='auto':engine='multilingual' if re.search(r'[A-Za-z]',line['text']) else 'chinese'
            reason=None
            if is_label(line['text']):reason='疑似段落或歌手标注，请确认这行确实被唱出'
            elif line['end']-line['start']>30 or sum(c.isalnum() for c in line['text'])>300:reason='本句过长，请先拆分为不超过30秒的短句'
            try:
                if reason:result=fallback(engine,reason)
                else:
                    a,b=crop_range(line,data['offset'],source.samplerate,len(source)/source.samplerate)
                    source.seek(round(a*source.samplerate));audio=source.read(round((b-a)*source.samplerate),dtype='float32',always_2d=True).mean(axis=1)
                    if len(audio)<400 or not np.isfinite(audio).all() or np.max(np.abs(audio))<1e-5:result=fallback(engine,'人声为空或无有效声音，保留句级参考')
                    else:
                        audio=soxr.resample(audio,source.samplerate,16000).astype('float32')
                        result=models.align(audio,line,engine)
                        if data['engine']=='auto' and engine=='chinese' and result['alignment']['status']=='fallback':
                            result=models.align(audio,line,'multilingual')
            except ValueError as e:result=fallback(engine,str(e))
            rows.append({'index':line['index'],**result})
    value={'key':key,'results':rows,'cached':False,'elapsedSeconds':time.perf_counter()-started}
    if not validate_cached(value,data['lines']):raise ValueError('字词结果未通过完整性验证')
    cache.mkdir(parents=True,exist_ok=True);temp=destination.with_suffix(f'.{os.getpid()}.tmp')
    temp.write_text(json.dumps(value,ensure_ascii=False,allow_nan=False),encoding='utf-8');temp.replace(destination)
    return value

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--input',required=True);parser.add_argument('--weights',required=True);parser.add_argument('--cache',required=True)
    args=parser.parse_args();os.environ.setdefault('TOKENIZERS_PARALLELISM','false')
    try:
        data=json.loads(Path(args.input).read_text(encoding='utf-8'))
        with contextlib.redirect_stdout(sys.stderr):result=run(data,args.weights,args.cache)
        print(json.dumps(result,ensure_ascii=False,allow_nan=False))
    except Exception as e:print(str(e),file=sys.stderr);return 1
    return 0
if __name__=='__main__':sys.exit(main())
