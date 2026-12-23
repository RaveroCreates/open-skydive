"""Build a verified offline fixture independently of the installer's downloader."""
import json, hashlib,sys,requests
from pathlib import Path
sys.path.insert(0,'ravero/bench')
from fetch import file
dest=Path('out/india/offline')
dest.mkdir(exist_ok=True)
for f in json.loads(Path('ravero/india/files.json').read_text()):
    p=dest/f['name']
    print('Staging',p,flush=True)
    if f['name']=='model.bin':
        file('abhishekgautamm/whisper-base-hinglish','ct2/int8/model.bin','c780320f133e2dffccaa95275716506ec3441e89',p)
    else:
        r=requests.get(f['url'],timeout=90)
        r.raise_for_status()
        p.write_bytes(r.content)
    if hashlib.sha256(p.read_bytes()).hexdigest()!=f['sha']:raise ValueError(p)
