"""Build a complete Windows setup from a staged Electron tree and verified offline assets."""
from pathlib import Path
import hashlib,json,shutil,sys,zipfile
dest=Path('out/standalone')
app=dest/'payload'
src=Path(sys.argv[1])
shutil.copytree(src,app,ignore=shutil.ignore_patterns('Start-*.cmd','check-munito.mjs','READ-ME.txt'))
res=app/'resources'
cli=res/'codex/bin/codex.exe'
def verify(p,digest):
    with p.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=digest:raise ValueError(p)
verify(cli,'a6820f2e507da17ca63f7d27b0ab1dae8481895f99f8f3192924c6c0fddd2213')
for f in ('desktop/main.mjs','desktop/ravero.mjs','desktop/india.mjs','desktop/india.py',
          'desktop/installed-apps.mjs','desktop/kws-apps.txt','desktop/speech-pool.mjs',
          'desktop/speech-worker.mjs','desktop/codex-bootstrap.mjs','desktop/codex-planner.mjs',
          'ui/app.mjs','ui/launch.mjs','ui/index.html','ui/style.css','ui/ravero-connect.mjs'):
    shutil.copyfile(f,res/'app'/f)
shutil.copyfile('ravero/Codex-NOTICE.txt',res/'codex/NOTICE.txt')
shutil.copyfile('LICENSE',res/'codex/LICENSE.txt')
shutil.copyfile('ravero/india/NOTICE.txt',res/'app/India-Voice-NOTICE.txt')
speech=res/'india154'
speech.mkdir()
for file in json.loads(Path('ravero/india/files.json').read_text()):
    p=Path('out/india/offline')/file['name']
    verify(p,file['sha'])
    if p.suffix in ('.whl','.zip'):
        with zipfile.ZipFile(p) as z:z.extractall(speech)
    else:shutil.copy(p,speech)
shutil.copytree('out/india/setup/kws',speech/'kws')
for name,digest in json.loads(Path('ravero/india/kws.json').read_text()).items():
    verify(speech/'kws'/(name.split('-')[0]+'.onnx' if name.endswith('.onnx') else name),digest)
shutil.copyfile('ravero/india/keywords.txt',speech/'kws/keywords.txt')
(speech/'threads.txt').write_text('3')
assert (speech/'python.exe').is_file()
def remove(folder):
    for p in sorted(folder.iterdir()):
        if p.is_dir():yield from remove(p)
        path=str(p.relative_to(app)).replace('/','\\').replace('$','$$')
        yield ('RMDir' if p.is_dir() else 'Delete')+' "$INSTDIR\\'+path+'"'
(dest/'remove.nsh').write_text('\n'.join(remove(app)),encoding='utf-8')
shutil.copyfile('ravero/standalone/setup.nsi',dest/'setup.nsi')
print('Standalone files',sum(p.is_file() for p in app.rglob('*')))
