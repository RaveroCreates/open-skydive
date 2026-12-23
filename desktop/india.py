"""Offline Whisper transducer for the Windows speech worker."""
import json, os, sys
from pathlib import Path
import numpy as np
import ctranslate2 as ct

def filters():
    hz = np.linspace(0, 8000, 201)
    m = np.linspace(0, 15 + np.log(8) * 27 / np.log(6.4), 82)
    edges = np.where(m < 15, m * 200 / 3, 1000 * np.exp((m - 15) * np.log(6.4) / 27))
    slopes = edges[:, None] - hz[None, :]
    width = np.diff(edges)[:, None]
    bank = np.maximum(0, np.minimum(-slopes[:-2] / width[:-1], slopes[2:] / width[1:]))
    return (bank * (2 / (edges[2:] - edges[:-2]))[:, None]).astype('f')

bank = filters()
window = np.hanning(401)[:-1].astype('f')
literal = list(range(33,127)) + list(range(161,173)) + list(range(174,256))
lookup = {chr(i): i for i in literal}
for i in range(256):
    if i not in literal:
        lookup[chr(256 + len(lookup) - len(literal))] = i

class Engine:
    def __init__(self, folder, threads=3, lang='en', short=True):
        self.short = short
        self.model = ct.models.Whisper(str(folder), device='cpu', compute_type='int8', intra_threads=threads)
        self.vocab = json.loads((Path(folder)/'vocabulary.json').read_text(encoding='utf8'))
        self.prompt = [self.vocab.index('<|'+s+'|>') for s in ['startoftranscript',lang,'transcribe','notimestamps']]

    def run(self, x):
        # Whisper uses 30 s encoder windows. FFT only the non-silent prefix.
        x = np.pad(x[:479680], (0,320))
        frames = np.lib.stride_tricks.sliding_window_view(np.pad(x,200,mode='reflect'),400)[::160][:-1]
        power = (abs(np.fft.rfft(frames*window))**2).astype('f')
        log = np.log10(np.maximum(1e-10, bank @ power.T))
        floor = max(-10., float(log.max()) - 8.)
        # CT2 supports variable-width Whisper features. Keep >=1 s of right context.
        width = min(3000, max(400, ((log.shape[1]+149)//50)*50)) if self.short else 3000
        feat = np.full((1,80,width), (floor+4)/4, dtype='f')
        feat[0,:,:log.shape[1]] = (np.maximum(log,floor)+4)/4
        out = self.model.generate(ct.StorageView.from_array(feat),[self.prompt],beam_size=1,
                                  max_length=min(320,24+len(x)//1200),suppress_blank=False,
                                  no_repeat_ngram_size=3,return_no_speech_prob=True)[0]
        ids = out.sequences_ids[0]
        raw = ''.join(self.vocab[i] for i in ids if i<50257)
        return bytes(lookup[c] for c in raw).decode('utf8','replace').strip()

def serve():
    import struct, time
    root = Path(sys.argv[1])
    settings = root/'threads.txt'
    if '--tune' in sys.argv:
        # Compare warm runs locally without recording the user or storing audio.
        test = (.004*np.sin(np.arange(16000)*.17)).astype('f')
        scores = {}
        for n in (2,3,4):
            model = Engine(root,n)
            model.run(test)
            timings=[]
            for _ in range(3):
                start=time.perf_counter()
                model.run(test)
                timings.append(time.perf_counter()-start)
            scores[n]=float(np.median(timings))
            del model
        print('CPU timing in seconds',scores,flush=True)
        settings.write_text(str(min(scores,key=scores.get)))
        return
    model = Engine(root,int(settings.read_text()) if settings.exists() else 3)
    model.run(np.zeros(8000,'f'))
    print('ready',flush=True)
    while True:
        header=sys.stdin.buffer.read(4)
        if not header:break
        size=struct.unpack('<I',header)[0]
        if not 0<size<=16000*30*4 or size%4:break
        data=sys.stdin.buffer.read(size)
        if len(data)!=size:break
        x=np.frombuffer(data,dtype='<f4')
        print(json.dumps(model.run(x) if np.max(np.abs(x))>.002 else ''),flush=True)

if __name__=='__main__':
    serve()
