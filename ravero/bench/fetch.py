from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import requests, hashlib, time

def file(repo,name,sha,dest):
    url=f'https://huggingface.co/{repo}/resolve/{sha}/{name}'
    info=requests.head(url,timeout=30)
    info.raise_for_status()
    size=int(info.headers['x-linked-size'])
    expected=info.headers['x-linked-etag'].strip('"')
    block=8*1024*1024
    def part(start):
        end=min(size,start+block)-1
        for attempt in range(4):
            try:
                res=requests.get(url,headers={'Range':f'bytes={start}-{end}'},timeout=90)
                res.raise_for_status()
                if len(res.content)==size:return res.content[start:end+1]
                if len(res.content)!=end-start+1:raise ValueError('Range length mismatch')
                return res.content
            except Exception:
                if attempt==3:raise
                time.sleep(2**attempt)
    with ThreadPoolExecutor(4) as pool, open(dest,'wb') as out:
        for piece in pool.map(part,range(0,size,block)):out.write(piece)
    assert hashlib.sha256(Path(dest).read_bytes()).hexdigest()==expected
    return dest
