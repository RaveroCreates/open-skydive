import {copyFileSync, mkdirSync} from 'node:fs'
const dir='out/wake'
const target=dir+'/input/resources/app/desktop/'
mkdirSync(target,{recursive:true})
copyFileSync('ravero/patch/wake.nsi',dir+'/wake.nsi')
for(const file of ['main.mjs','india.mjs','ravero.mjs','kws-apps.txt'])copyFileSync('desktop/'+file,target+file)
