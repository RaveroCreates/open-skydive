// Replay 16 kHz float PCM through the actual detector, VAD, ASR and wake gate.
import {EventEmitter} from 'node:events'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const [root,desktop,clips,python,...ids]=process.argv.slice(2)
const mod=name=>import(pathToFileURL(resolve(desktop,name+'.mjs')))
const {indiaWorker}=await mod('india')
const {speechCommand,wakeListener,labelForApp}=await mod('ravero')
const port=new EventEmitter()
port.close=()=>{}
const active=new Int32Array([1])
const push=(event)=>port.emit('message',{generation:active[0],...event})
const results=[]
const watchdog=setTimeout(()=>process.exit(2),90000)
indiaWorker(port,{path:root,active},python)
try{
 for(const id of ids){
  const gate=wakeListener()
  const launches=[]
  let detected=false, addressed=false
  await new Promise((done,reject)=>{
   port.postMessage=msg=>{
    if(msg.wakeHit)detected=true
    if(msg.ready)setImmediate(()=>{
      const bytes=readFileSync(resolve(clips,id+'.f32'))
      const data=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4)
      for(let n=0;n<data.length;n+=512)push({type:'pcm',samples:data.slice(n,n+512)})
      push({type:'drain'})
    })
    if(msg.final){
      const parsed=gate(speechCommand(msg.text))
      if(parsed.addressed && parsed.command.split(/\s+/).length>=4)addressed=true
      const app=parsed.addressed&&labelForApp(parsed.command)
      if(app)launches.push(app)
      console.log('VOICE',id,detected,msg.text,'=>',app||'-')
    }
    if(msg.drained)setImmediate(done)
   }
   push({type:'start',wakeMode:true})
  })
  if(['800','801','802','803'].includes(id)){
    assert.ok(detected&&addressed,'Missing wake or command on '+id)
    assert.deepEqual(launches,[],id)
  }
  results.push({id,detected,launches})
  active[0]++
 }
 for(const {id,detected,launches} of results){
  const expected={0:'chrome',1:'notepad',3:'calculator',30:'chrome',31:'notepad',32:'calculator',33:'paint',39:'chrome',40:'chrome'}[id]
  if(expected){assert.ok(detected,id);assert.deepEqual(launches,[expected],id)}
  if(['4','5','34','35','36','37','38','42','43'].includes(id))assert.deepEqual(launches,[],id)
 }
}finally{clearTimeout(watchdog);push({type:'close'})}
