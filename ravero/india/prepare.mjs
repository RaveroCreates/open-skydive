import {copyFileSync, mkdirSync, cpSync, readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {createHash} from 'node:crypto'
const dir='out/india'
function copy(src,dest){
 const target=join(dir,dest)
 mkdirSync(dirname(target),{recursive:true})
 copyFileSync(src,target)
}
for(const f of ['main.mjs','ravero.mjs','india.mjs','kws-apps.txt','india.py','speech-pool.mjs','speech-worker.mjs','codex-bootstrap.mjs','codex-planner.mjs']){
 copy('desktop/'+f,'input/resources/app/desktop/'+f)
}
for(const f of ['app.mjs','launch.mjs','ravero-connect.mjs','index.html','style.css'])copy('ui/'+f,'input/resources/app/ui/'+f)
copy('ravero/patch/india.nsi','india.nsi')
copy('desktop/india.py','setup/india.py')
for(const file of ['install.ps1','files.json','download.py'])copy('ravero/india/'+file,'setup/'+file)
const kws=process.argv[2]
for(const [name,sha] of Object.entries(JSON.parse(readFileSync('ravero/india/kws.json')))){
 const src=join(kws,name)
 if(createHash('sha256').update(readFileSync(src)).digest('hex')!==sha)throw Error(name)
 copy(src,'setup/kws/'+name.split('.')[0].split('-')[0]+(name.endsWith('.txt')?'.txt':'.onnx'))
}
copy('ravero/india/keywords.txt','setup/kws/keywords.txt')
copy('ravero/india/NOTICE.txt','input/resources/app/India-Voice-NOTICE.txt')
