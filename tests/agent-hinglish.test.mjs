import {test} from 'node:test'
import assert from 'node:assert/strict'
import {appIndex,installedLaunch} from '../desktop/installed-apps.mjs'
import {wakeListener,speechCommand,voiceStop,labelForApp} from '../desktop/ravero.mjs'
const index=appIndex([{Name:'Alpine Notes',AppID:'Vendor_1!Notes'},{Name:'Zen',AppID:'x'},{Name:'Zen',AppID:'y'},{Name:'Bad',AppID:'cmd /c anything'}])
test('local launches use unique registered names and no argument interpolation',()=>{
  for(const s of ['Open Alpine Notes','Jarvis, Alpine Notes ko kholo','Alpine Notes open kar do','Alpine Notes खोलो'])
    assert.equal(installedLaunch(s,index)?.id,'Vendor_1!Notes')
  for(const s of ['open zen','open bad','alpine notes mat kholo','open Alpine Notes && exit','open Alpine Notes and write','Alpine Notes kholo aur phir band karo'])
    assert.equal(installedLaunch(s,index),undefined)
})
test('arbitrary mixed-language task survives wake and stays out of local launch',()=>{
  const task='Chrome kholo aur latest reports compare karke summary banao'
  const phrase=speechCommand('Jarvis, '+task)
  assert.equal(phrase.command,task)
  assert.ok(phrase.addressed)
  assert.ok(!labelForApp(phrase.command))
  let now=0
  const gate=wakeListener(()=>now,true)
  gate(speechCommand('Jarvis'))
  assert.ok(gate(speechCommand(task)).addressed)
  assert.ok(!gate(speechCommand(task)).addressed)
  gate(speechCommand('Jarvis'))
  now+=5000
  assert.ok(!gate(speechCommand(task)).addressed)
  assert.ok(voiceStop('Jarvis ruko'))
  assert.ok(!voiceStop('type ruko'))
})
import {corroboratesWake} from '../desktop/ravero.mjs'
test('short ambiguous detections require independent support for the selected name',()=>{
  for(const s of ['java sikhna hai','javascript kholo','yah jarvis ki awaaz hai','travis music play karo'])
    assert.equal(corroboratesWake(s,'JARVIS'),false)
  assert.ok(corroboratesWake('jarvus screen dekho','Jarvis'))
  assert.ok(corroboratesWake('Friday, read this','FRIDAY'))
})
