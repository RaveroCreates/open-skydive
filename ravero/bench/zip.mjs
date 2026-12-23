import { Speech } from '../../desktop/speech.mjs'
import {readFileSync,readdirSync} from 'node:fs'
let result=[]
const dir=readdirSync('voice-pack').includes('tokens.txt')?'voice-pack':'voice-pack/'+readdirSync('voice-pack').find(n=>n.includes('zipformer'))
const s=new Speech(dir,(t,f)=>{if(f)result.push(t)},'fast')
for(const path of JSON.parse(readFileSync('clips.json'))){
 const data=readFileSync(path)
 const x=new Float32Array(data.buffer,data.byteOffset,data.length/4)
 s.reset();result=[]
 const start=performance.now()
 for(let i=0;i<x.length;i+=512)s.push(x.subarray(i,i+512))
 s.drain()
 console.log('ZIP '+JSON.stringify([performance.now()-start,result.join(' ')]))
}
