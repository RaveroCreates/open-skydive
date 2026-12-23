import {copyFileSync, mkdirSync} from 'node:fs'
const dir='out/agent'
const target=dir+'/input/resources/app/desktop/'
mkdirSync(target,{recursive:true})
copyFileSync('ravero/patch/agent.nsi',dir+'/agent.nsi')
for(const file of ['installed-apps.mjs','main.mjs','india.mjs','ravero.mjs','kws-apps.txt'])copyFileSync('desktop/'+file,target+file)
const ui=dir+'/input/resources/app/ui/'
mkdirSync(ui,{recursive:true})
for(const file of ['app.mjs','launch.mjs','ravero-connect.mjs','index.html','style.css'])copyFileSync('ui/'+file,ui+file)
