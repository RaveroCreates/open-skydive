# HiACC (Shruti Singh, CC BY 4.0, doi:10.5281/zenodo.15551669), Trelis adult eval subset.
import io,json,subprocess,time,sys,re,platform,os,random
from pathlib import Path
sys.path.insert(0,'desktop')
import numpy as np, soundfile as sf, pyarrow.parquet as pq
from scipy.signal import resample_poly
from huggingface_hub import hf_hub_download,snapshot_download
from rapidfuzz.distance import Levenshtein
from unidecode import unidecode
from india import Engine
from fetch import file
print('CPU',platform.processor(),os.cpu_count(),flush=True)
path=file('datasets/Trelis/hiacc-adult-test-eval','data/adult_test-00000-of-00001.parquet','45782b4752f1e353173cd0b940332a984fc0a249','eval.parquet')
data=pq.read_table(path)
indices=list(range(len(data)))
random.Random(153).shuffle(indices)
clips=[]
for group in ['English','Mixed']:
    n=0
    for i in indices:
        ref=data['transcription'][i].as_py()
        if not re.search('[a-zA-Z]',ref) or bool(re.search('[ऀ-ॿ]',ref)) != (group=='Mixed'): continue
        audio,sr=sf.read(io.BytesIO(data['audio'][i].as_py()['bytes']),dtype='float32')
        if not 1<len(audio)/sr<9: continue
        if audio.ndim>1: audio=audio.mean(axis=1)
        if sr!=16000: audio=resample_poly(audio,16000,sr)
        clips.append((group,ref,audio.astype('f')))
        n+=1
        if n==24: break
    assert n>=10
for i,cmd in enumerate(['open google chrome','open notepad','launch calculator','jarvis open chrome','start paint','open microsoft edge']):
    a,sr=sf.read(f'cmd{i}.wav',dtype='float32')
    clips.append(('Commands',cmd,resample_poly(a,16000,sr).astype('f')))
paths=[]
for i,(_,_,x) in enumerate(clips):
    paths.append(f'a{i}.raw')
    x.tofile(paths[-1])
Path('clips.json').write_text(json.dumps([paths[0]]+paths))
def norm(s):
    return re.findall('[a-z0-9]+',s.lower().replace("'",""))
def sounds(s):
    # Cross-script approximation, not WER. Drop vowels and merge repeated consonants.
    return re.sub(r'(.)\1+',r'\1',re.sub('[^bcdfghjklmnpqrstvwxyz]','',unidecode(s).lower()))
def report(name,preds):
    assert len(preds)==len(clips)
    for group in ['English','Mixed','Commands']:
        ms=[];edits=total=correct=0;sec=0
        for (kind,ref,x),(t,hyp) in zip(clips,preds):
            if kind!=group:continue
            fn=sounds if group=='Mixed' else norm
            a,b=fn(ref),fn(hyp)
            edits+=Levenshtein.distance(a,b);total+=len(a);ms.append(t);sec+=len(x)/16000
            correct+=int(a==b)
        print('BENCH',name,group,len(ms),'error%',round(100*edits/total,2),'exact',correct,'compute_ms_p50_p95',np.percentile(ms,[50,95]).round().tolist(),'RTF',round(sum(ms)/1000/sec,3),flush=True)
    print('COMMANDS',name,[x[1] for x in preds[-6:]],flush=True)
out=subprocess.check_output(['node','ravero/bench/zip.mjs'],encoding='utf8')
report('Zipformer',[json.loads(x[4:]) for x in out.splitlines() if x.startswith('ZIP ')][1:])
def test(name,folder,lang,short=False):
    model=Engine(folder,3,lang,short)
    model.run(clips[0][2]);preds=[]
    for _,_,x in clips:
        t=time.perf_counter();hyp=model.run(x);preds.append(((time.perf_counter()-t)*1000,hyp))
    report(name,preds)
h=snapshot_download('abhishekgautamm/whisper-base-hinglish',revision='c780320f133e2dffccaa95275716506ec3441e89',allow_patterns=['ct2/int8/*.json'],local_dir='hinglish')
file('abhishekgautamm/whisper-base-hinglish','ct2/int8/model.bin','c780320f133e2dffccaa95275716506ec3441e89',Path(h)/'ct2/int8/model.bin')
test('Hinglish',Path(h)/'ct2/int8','en')
test('HinglishFast',Path(h)/'ct2/int8','en',True)
k=snapshot_download('kapturecx/Kalam-base',revision='c27b3a15ec42a69c36fc435ac55893cef0d3e1a7',allow_patterns=['*.json','*.txt'],local_dir='hf-kalam')
file('kapturecx/Kalam-base','model.safetensors','c27b3a15ec42a69c36fc435ac55893cef0d3e1a7',Path(k)/'model.safetensors')
subprocess.run(['ct2-transformers-converter','--model',k,'--output_dir','kalam','--quantization','int8'],check=True)
for lang in ['en','hi']:test('Kalam-'+lang,'kalam',lang)

for lang in ['en','hi']:test('KalamFast-'+lang,'kalam',lang,True)
