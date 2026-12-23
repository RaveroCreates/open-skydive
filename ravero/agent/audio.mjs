// Test-only PCM16 mono, 16 kHz. No microphone or account data.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
mkdirSync('out/voice-test',{recursive:true})
for(const id of [800,801,802,803]){
  const pcm=gunzipSync(Buffer.from(readFileSync('ravero/agent/fixtures/'+id+'.pcm.gz.b64','ascii'),'base64'))
  const samples=Float32Array.from(new Int16Array(pcm.buffer,pcm.byteOffset,pcm.length/2),v=>v/32768)
  writeFileSync('out/voice-test/'+id+'.f32',Buffer.from(samples.buffer))
  const data=Buffer.concat([Buffer.alloc(32000),pcm,Buffer.alloc(80000)])
  const header=Buffer.alloc(44)
  header.write('RIFF')
  header.writeUInt32LE(36+data.length,4)
  header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16)
  header.writeUInt16LE(1,20)
  header.writeUInt16LE(1,22)
  header.writeUInt32LE(16000,24)
  header.writeUInt32LE(32000,28)
  header.writeUInt16LE(2,32)
  header.writeUInt16LE(16,34)
  header.write('data',36)
  header.writeUInt32LE(data.length,40)
  writeFileSync('out/voice-test/'+id+'.wav',Buffer.concat([header,data]))
}
