import {execFile} from 'node:child_process'
import {join} from 'node:path'

const key = s => s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase()
export function appIndex(rows) {
  const map = new Map()
  for (const {Name,AppID} of rows) {
    if(typeof Name !== 'string' || typeof AppID !== 'string' || !Name.trim())continue
    const k=key(Name)
    // Explorer accepts only a registered identifier. Never pass a spoken path or arguments.
    const valid=/^[\p{L}\p{N}_.{}][\p{L}\p{N}_.!{}() -]{0,240}$/u.test(AppID)
    map.set(k,valid && (!map.has(k)||map.get(k)?.id===AppID)?{name:Name,id:AppID}:null)
  }
  return map
}
export function installedLaunch(text,index) {
  const s=key(text).replace(/^(?:hey )?jarvis[, .!]+/,'').replace(/[.!?।]+$/,'')
  const name=/^(?:open|launch|start) (.+)$/u.exec(s)?.[1] ??
    /^(.+?) (?:ko )?(?:khol(?:o| do| de| dijiye)|open kar(?:o| do| de|na)|खोलो|खोल दो|ओपन करो)$/u.exec(s)?.[1]
  if(!name||/\b(?:mat|nahi|nahin|never|not|and|then|aur|phir|or)\b|मत|नहीं|और|फिर/u.test(name))return
  return index.get(name)??undefined
}
export function readApps() {
  return new Promise(resolve=>{
    if(process.platform!=='win32'||!process.env.SystemRoot)return resolve([])
    const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
    execFile(ps,['-NoProfile','-NonInteractive','-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress'],
      {windowsHide:true,timeout:12000,maxBuffer:2097152},(err,out)=>{
        try {resolve(err?[]:[].concat(JSON.parse(out.trim())).filter(Boolean))}catch{resolve([])}
      })
  })
}
