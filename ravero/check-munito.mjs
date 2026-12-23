// A synthetic two-panel PNG exercises vision without capturing the user's desktop.
import { deflateSync, crc32 } from 'node:zlib'
import { endpoint, fleet, makeRouter } from './resources/app/desktop/ravero.mjs'
const u32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
function chunk(type, data) {
  const bytes = Buffer.concat([Buffer.from(type), data])
  return Buffer.concat([u32(data.length), bytes, u32(crc32(bytes))])
}
const left = Math.random() < 0.5
const row = Buffer.alloc(1 + 512 * 3)
for (let x = 0; x < 512; x++) row[1 + 3 * x + (x < 256 === left ? 0 : 2)] = 255
const png = Buffer.concat([
  Buffer.from('89504e470d0a1a0a', 'hex'),
  chunk(
    'IHDR',
    Buffer.concat([u32(512), u32(320), Buffer.from([8, 2, 0, 0, 0])]),
  ),
  chunk('IDAT', deflateSync(Buffer.concat(Array(320).fill(row)))),
  chunk('IEND', Buffer.alloc(0)),
])
const key = process.env.CHAT_API_KEY
if (!key) throw Error('Missing Munito key')
const body = {
  model: fleet[0],
  max_tokens: 24,
  temperature: 0,
  messages: [
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: 'Which side is red? Reply with just LEFT or RIGHT.',
        },
        {
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,' + png.toString('base64') },
        },
      ],
    },
  ],
}
try {
  const start = Date.now()
  const res = await makeRouter()(
    fetch,
    endpoint,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
    { trace: console.log },
  )
  if (!res.ok) throw Error('Munito HTTP ' + res.status)
  const data = await res.json()
  const ok =
    data.choices?.[0]?.message?.content
      ?.trim()
      .toUpperCase()
      .replace(/[.!]/g, '') === (left ? 'LEFT' : 'RIGHT')
  console.log(
    'Synthetic vision test',
    ok ? 'PASS' : 'FAIL',
    'elapsed ms',
    Date.now() - start,
    'input',
    data.usage?.prompt_tokens,
    'output',
    data.usage?.completion_tokens,
  )
  if (!ok) process.exitCode = 1
} catch (e) {
  console.error('Vision check failed:', e.message)
  process.exitCode = 1
}
