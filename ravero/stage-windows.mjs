import { stageApp } from '../tools/stage-app.mjs'
import { join, resolve } from 'node:path'
import {
  copyFileSync,
  cpSync,
  rmSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
const dir = resolve('portable')
cpSync('node_modules/electron/dist', dir, { recursive: true })
const resources = join(dir, 'resources')
rmSync(join(resources, 'default_app.asar'), { force: true })
renameSync(join(dir, 'electron.exe'), join(dir, 'Ravero.exe'))
stageApp('win32-x64', join(resources, 'app'), {
  withVoice: resolve('voice-pack'),
  resourcesDir: resources,
})
for (const name of [
  'check-munito.mjs',
  'READ-ME.txt',
  'Freefall-LICENSE.txt',
  'Start-Auto.cmd',
  'Start-Codex.cmd',
  'Start-Ravero.cmd',
])
  copyFileSync(join('ravero', name), join(dir, name))
writeFileSync(
  'packaged-smoke.cjs',
  `const {app,BrowserWindow,safeStorage}=require('electron')
app.whenReady().then(async()=>{
try{
 const {Memory}=await import('./desktop/ravero-memory.mjs')
 const m=new Memory(app.getPath('userData'),safeStorage,'smoke')
 m.control('memory on')
 m.control('remember that I prefer Java')
 const loaded=new Memory(app.getPath('userData'),safeStorage,'smoke')
 if(loaded.facts[0]!=='I prefer Java')throw Error('Encrypted memory failed')
 loaded.control('forget everything')
 const win=new BrowserWindow({show:false})
 await win.loadFile(require('node:path').join(__dirname,'ui/index.html'))
 if(!await win.webContents.executeJavaScript("!!document.getElementById('launchCodexLogin')"))throw Error('Missing Codex login')
 console.log('Packaged storage and Codex UI verified')
 app.exit(0)
}catch(e){console.error(e);app.exit(1)}
})`,
)
