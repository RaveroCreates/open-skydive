"""Resumable, integrity-checked public voice-model downloads. No microphone access."""
import concurrent.futures, hashlib, json, sys, time, urllib.request
from pathlib import Path
root = Path(__file__).parent
entry = next(f for f in json.loads((root/'files.json').read_text()) if f['name']=='model.bin')
target = Path(sys.argv[1])
block = 8388608
def get(i):
    path = Path(str(target)+'.'+str(i))
    digest = entry['chunks'][i]
    if path.exists() and hashlib.sha256(path.read_bytes()).hexdigest()==digest:
        return path
    start = block*i
    end = min(start+block,entry['size'])-1
    for attempt in range(3):
        try:
            url = entry['url']+['','?download=true','?part='+str(i)][attempt]
            request=urllib.request.Request(url,headers={'Range':f'bytes={start}-{end}','User-Agent':'Ravero/1.5.4'})
            with urllib.request.urlopen(request,timeout=30) as response:
                if response.status == 200:
                    data = response.read(entry['size']+1)[start:end+1]
                else:
                    data = response.read(block+1)
            if hashlib.sha256(data).hexdigest()!=digest:raise ValueError('incorrect content')
            path.write_bytes(data)
            print('Verified model part',i+1,'of',len(entry['chunks']),flush=True)
            return path
        except Exception as exc:
            print('Retrying part',i+1,type(exc).__name__,flush=True)
            if attempt==2:raise RuntimeError('Voice download interrupted') from None
            time.sleep(attempt+1)
with concurrent.futures.ThreadPoolExecutor(4) as pool, target.open('wb') as output:
    for p in pool.map(get,range(len(entry['chunks']))):
        output.write(p.read_bytes())
