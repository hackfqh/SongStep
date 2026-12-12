"""Approved NCM conversion spike, no modification of original files.
Format reference: ncmdump 0.1.1 (PyPI archive SHA256
662f2af78d65d5cb1566226e8e66b5b13ddfd6b7128319611a8163d69a2b97c2, MIT).
Does not rewrite tags/artwork or depend on metadata format hints.
"""
from pathlib import Path
import hashlib,json,os,struct,subprocess,time
ROOT=Path(__file__).resolve().parent
source=Path(os.environ.get('RAP_NCM_SOURCE',str(Path.home()/'Music'/'sample.ncm')))
started=time.monotonic()
def exact(f,n):
 b=f.read(n)
 if len(b)!=n:raise ValueError('Truncated NCM')
 return b
def u32(f):return struct.unpack('<I',exact(f,4))[0]
with source.open('rb') as f:
 size=source.stat().st_size
 if exact(f,8)!=b'CTENFDAM':raise ValueError('Invalid NCM header')
 exact(f,2)
 n=u32(f)
 if not 16<=n<=4096 or n%16:raise ValueError('Invalid key length')
 encrypted=bytes(x^0x64 for x in exact(f,n))
 decoded=subprocess.run(['/usr/bin/openssl','enc','-d','-aes-128-ecb','-K','687a4852416d736f356b496e62617857'],input=encrypted,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=True).stdout
 if not decoded.startswith(b'neteasecloudmusic') or len(decoded)<=17:raise ValueError('Invalid NCM key')
 key=decoded[17:];box=list(range(256));j=0
 for i in range(256):
  j=(j+box[i]+key[i%len(key)])&255;box[i],box[j]=box[j],box[i]
 stream=bytes(box[(box[i]+box[(i+box[i])&255])&255] for i in range(256))
 meta=u32(f)
 if meta>16*1024**2 or f.tell()+meta+13>=size:raise ValueError('Invalid metadata')
 f.seek(meta+5,1);image_space=u32(f);image_size=u32(f)
 if image_size>image_space or image_space>32*1024**2 or f.tell()+image_space>=size:raise ValueError('Invalid artwork')
 f.seek(image_space,1)
 data=bytearray(f.read())
 for offset in range(256):
  idx=(offset+1)&255
  data[offset::256]=bytes(x^stream[idx] for x in data[offset::256])
 fmt='flac' if data.startswith(b'fLaC') else 'mp3' if data.startswith(b'ID3') or data[0]==255 and data[1]&0xe0==0xe0 else None
 if not fmt:raise ValueError('Unsupported decrypted audio signature')
 out=ROOT/('回首.'+fmt);out.write_bytes(data)
result={'source':str(source),'sourceSha256':hashlib.sha256(source.read_bytes()).hexdigest(),'converted':str(out),'convertedSha256':hashlib.sha256(data).hexdigest(),'format':fmt,'bytes':len(data),'conversionSeconds':time.monotonic()-started}
(ROOT/'conversion.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(result,ensure_ascii=False,indent=2))
