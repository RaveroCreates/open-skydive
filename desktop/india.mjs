import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  speechCommand,
  corroboratesWake,
  labelForApp,
  acousticLaunch,
  splitWakeLaunch,
} from './ravero.mjs'

// Keep audio in anonymous local pipes. A generation change discards stale replies.
export function indiaWorker(
  port,
  { path: root, active },
  python = join(root, 'python.exe'),
) {
  const { Vad, KeywordSpotter } = createRequire(import.meta.url)(
    'sherpa-onnx-node',
  )
  const model = join(root, 'silero_vad.onnx')
  const vad = new Vad(
    {
      sileroVad: {
        model,
        threshold: 0.48,
        minSilenceDuration: 0.192,
        minSpeechDuration: 0.16,
        maxSpeechDuration: 26,
        windowSize: 512,
      },
      sampleRate: 16000,
      numThreads: 1,
      provider: 'cpu',
    },
    30,
  )
  const kwsPath = (f) => join(root, 'kws', f)
  const kws = new KeywordSpotter({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: kwsPath('encoder.onnx'),
        decoder: kwsPath('decoder.onnx'),
        joiner: kwsPath('joiner.onnx'),
      },
      tokens: kwsPath('tokens.txt'),
      numThreads: 1,
      provider: 'cpu',
    },
    keywordsFile: kwsPath('keywords.txt'),
    keywordsThreshold: 0.12,
    keywordsScore: 3,
    maxActivePaths: 8,
    numTrailingBlanks: 1,
  })
  let retrySpotter
  let appSpotter
  function appHint(audio, lead = 0) {
    appSpotter ??= new KeywordSpotter({
      ...kws.config,
      keywordsFile: fileURLToPath(new URL('./kws-apps.txt', import.meta.url)),
      keywordsScore: 3.5,
    })
    const candidate = appSpotter.createStream()
    if (lead)
      candidate.acceptWaveform({
        sampleRate: 16000,
        samples: new Float32Array(lead),
      })
    candidate.acceptWaveform({ sampleRate: 16000, samples: audio })
    candidate.acceptWaveform({
      sampleRate: 16000,
      samples: new Float32Array(8000),
    })
    while (appSpotter.isReady(candidate)) {
      appSpotter.decode(candidate)
      const { keyword } = appSpotter.getResult(candidate)
      if (keyword) return keyword
    }
  }
  const proc = spawn(
    python,
    [fileURLToPath(new URL('./india.py', import.meta.url)), root],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        ...process.env,
        OPENBLAS_NUM_THREADS: '1',
        PYTHONDONTWRITEBYTECODE: '1',
      },
    },
  )
  let current = 0,
    onsetId,
    stream,
    wake = false,
    hit = false,
    origin = 0,
    cursor = 0,
    ready = false,
    closed = false,
    draining = false
  const queue = []
  let pending = null,
    carry = null
  // Start decoding at 192 ms, but wait through a natural pause before acting.
  // If speech resumes, join the utterance and discard the speculative answer.
  function release() {
    if (!pending) return
    const r = pending
    pending = null
    clearTimeout(r.wait)
    r.released = true
    if (r.text !== undefined) finish(r)
  }
  function extend() {
    if (!pending) return
    carry = pending
    pending = null
    clearTimeout(carry.wait)
    carry.cancelled = true
  }
  function live(g) {
    return g && g === current && g === Atomics.load(active, 0)
  }
  function send(data) {
    if (live(current)) port.postMessage({ generation: current, ...data })
  }
  function reset() {
    if (pending) clearTimeout(pending.wait)
    pending = null
    carry = null
    vad.clear()
    vad.reset()
    current = 0
    onsetId = undefined
    stream = null
    hit = draining = false
    origin = cursor = 0
    for (const r of queue) {
      clearTimeout(r.timer)
      r.cancelled = true
    }
  }
  function drained() {
    if (draining && !queue.some((r) => live(r.g) && !r.cancelled)) {
      send({ drained: true })
      reset()
    }
  }
  const watchdog = setTimeout(() => proc.kill(), 30000)
  function fail() {
    clearTimeout(watchdog)
    if (!closed) {
      closed = true
      proc.kill()
      throw Error('Offline India speech engine stopped')
    }
  }
  proc.once('error', fail)
  proc.once('exit', fail)
  proc.stdin.on('error', fail)
  function shutdown() {
    closed = true
    clearTimeout(watchdog)
    reset()
    proc.kill()
  }
  port.once('close', shutdown)
  function finish(r) {
    if (r.cancelled || !live(r.g)) return
    let text = r.text
    if (text && r.hit) {
      // Only a time-aligned leading hit can address an utterance. Keep the
      // original cropped transcript for complex tasks if full ASR loses the wake.
      if (r.full) {
        const split = splitWakeLaunch(text, r.hit.name)
        if (split && !/\b(?:mat|nahi|nahin|never|dont)\b|मत|नहीं/i.test(r.body))
          text = split
        else if (wake && r.body && !speechCommand(text).addressed) {
          // On short clips a partial word can sound like the entire wake.
          // Require the full decoding to support that interpretation.
          if (r.samples.length >= 32000 || corroboratesWake(text, r.hit.name))
            text = r.hit.name + ' ' + r.body
        }
      }
      const p = speechCommand(text)
      if (!p.addressed && labelForApp(p.command))
        text = r.hit.name + ' ' + p.command
    }
    if (!text) send({ unrecognized: true, onsetId: r.onsetId })
    else {
      if (r.hit && speechCommand(text).addressed) send({ wakeHit: true })
      send({ text, final: true, onsetId: r.onsetId })
    }
  }
  createInterface({ input: proc.stdout }).on('line', (line) => {
    if (line === 'ready') {
      clearTimeout(watchdog)
      ready = true
      port.postMessage({ warmed: true })
      send({ ready: true })
      return
    }
    const r = queue.shift()
    if (!r) return
    clearTimeout(r.timer)
    if (live(r.g) && !r.cancelled) {
      r.text = JSON.parse(line)
      if (r.cut && !r.full && !labelForApp(speechCommand(r.text).command)) {
        // Keep the full-phrase path for non-launch speech and ambiguous cuts.
        // Each retry stays bound to the same mic generation and onset.
        if (
          r.samples.length < 64000 &&
          /(?:^(?:open|launch|start) | kh| open )/i.test(r.text) &&
          !/\b(?:mat|nahi|never|dont|and|then|or|aur|phir)\b/i.test(r.text)
        ) {
          const hint =
            appHint(r.samples) ||
            appHint(r.samples, 1600) ||
            appHint(r.samples, 2880)
          const command = acousticLaunch(r.text, hint)
          if (command) r.text = command
        }
        if (
          wake &&
          r.text &&
          r.samples.length > 72000 &&
          !speechCommand(r.text).addressed
        ) {
          // Don't run the entire decoder twice for a long dictation.
          r.text = r.hit.name + ' ' + r.text
        } else if (
          !labelForApp(speechCommand(r.text).command) &&
          !queue.length
        ) {
          r.body = r.text
          r.full = true
          r.text = undefined
          queue.push(r)
          transmit(r, r.samples)
          return
        }
      }
      if (r.released) finish(r)
    }
    drained()
  })
  function transmit(r, samples) {
    r.timer = setTimeout(() => proc.kill(), 20000)
    const header = Buffer.alloc(4)
    header.writeUInt32LE(samples.byteLength)
    proc.stdin.write(header)
    proc.stdin.write(
      Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength),
    )
  }
  // Retry only a short prefix and convert detector times back to the original
  // samples. The command audio passed to Whisper is never resampled.
  function prefixHit(samples, start, detector = kws, rate = 1) {
    const prefix = detector.createStream()
    let audio = samples.subarray(0, 20000)
    if (rate !== 1) {
      const adjusted = new Float32Array(Math.floor((audio.length - 1) / rate))
      for (let i = 0; i < adjusted.length; i++) {
        const pos = i * rate,
          j = Math.floor(pos)
        adjusted[i] = audio[j] + (audio[j + 1] - audio[j]) * (pos - j)
      }
      audio = adjusted
    }
    const lead = 1600
    prefix.acceptWaveform({
      sampleRate: 16000,
      samples: new Float32Array(lead),
    })
    prefix.acceptWaveform({
      sampleRate: 16000,
      samples: audio,
    })
    prefix.acceptWaveform({
      sampleRate: 16000,
      samples: new Float32Array(6400),
    })
    while (detector.isReady(prefix)) {
      detector.decode(prefix)
      const res = detector.getResult(prefix)
      if (res.keyword && res.timestamps?.length) {
        const base = start - lead * rate
        return {
          name: res.keyword,
          first: base + res.timestamps[0] * 16000 * rate,
          end: base + 16000 * (res.timestamps.at(-1) * rate + 0.04),
        }
      }
    }
  }
  function leading(candidate, start, length) {
    return (
      candidate &&
      candidate.first >= start - 2048 &&
      candidate.first <= start + 5600 &&
      candidate.end > start &&
      candidate.end <= start + Math.min(length + 1600, 16000)
    )
  }
  function recover(samples, start) {
    const direct = prefixHit(samples, start)
    if (leading(direct, start, samples.length)) return direct
    retrySpotter ??= new KeywordSpotter({
      ...kws.config,
      keywordsThreshold: 0.035,
      keywordsScore: 4.5,
      maxActivePaths: 16,
    })
    const votes = []
    for (const rate of [0.85, 1.05, 1.15, 0.8]) {
      const vote = prefixHit(samples, start, retrySpotter, rate)
      if (!leading(vote, start, samples.length)) continue
      const match = votes.find(
        (h) => h.name === vote.name && Math.abs(h.end - vote.end) < 2240,
      )
      if (match)
        return {
          ...match,
          recovered: true,
          end: Math.round((match.end + vote.end) / 2),
        }
      votes.push(vote)
    }
    return null
  }
  function listen(samples) {
    if (stream && !hit) {
      stream.acceptWaveform({ sampleRate: 16000, samples })
      while (kws.isReady(stream)) {
        kws.decode(stream)
        const result = kws.getResult(stream)
        if (result.keyword && result.timestamps?.length) {
          const times = result.timestamps
          hit = {
            name: result.keyword,
            first: origin + 16000 * times[0],
            end: origin + 16000 * (times.at(-1) + 0.04),
          }

          break
        }
      }
    }
  }
  function segments() {
    while (!vad.isEmpty()) {
      let { samples, start } = vad.front(false)
      if (!hit && stream) listen(new Float32Array(6400))
      // Sherpa timestamps are relative to this keyword stream, VAD offsets
      // are relative to the microphone session. Keep only a leading wake.
      let mark = leading(hit, start, samples.length) ? hit : null
      if (!mark && wake && !carry && samples.length >= 5120)
        mark = recover(samples, start)
      hit = false
      if (wake) {
        stream = kws.createStream()
        origin = cursor
      }
      vad.pop()
      if (pending) extend()
      if (carry) {
        const gap = 2880
        const combined = new Float32Array(
          carry.samples.length + gap + samples.length,
        )
        combined.set(carry.samples)
        combined.set(samples, carry.samples.length + gap)
        samples = combined
        mark = carry.hit
        start = carry.start
        carry = null
      }
      if (samples.length < 5120) {
        send({ unrecognized: true, onsetId })
        continue
      }
      const cut = mark ? Math.round(mark.end - start) : 0
      const r = { g: current, onsetId, hit: mark, samples, start, cut }
      if (cut && samples.length - cut < 3200 && !mark.recovered) {
        r.text = mark.name
        pending = r
        if (draining) release()
        else r.wait = setTimeout(release, 760)
        continue
      }
      if (queue.length >= 4) {
        send({ unrecognized: true, onsetId })
        continue
      }
      queue.push(r)
      pending = r
      if (draining || samples.length > 416000) release()
      else r.wait = setTimeout(release, 760)
      if (r.cut && samples.length - r.cut < 3200) r.cut = 0
      transmit(r, r.cut ? samples.subarray(r.cut) : samples)
    }
  }
  port.on(
    'message',
    ({ type, generation: g, samples, onsetId: id, wakeMode }) => {
      if (type === 'close') {
        shutdown()
        port.close()
        return
      }
      if (type === 'warm') {
        if (ready) port.postMessage({ warmed: true })
        return
      }
      if (type === 'reset') {
        if (g === current) reset()
        return
      }
      if (type === 'start' && g === Atomics.load(active, 0)) {
        reset()
        current = g
        wake = wakeMode
        if (wake) stream = kws.createStream()
        if (ready) send({ ready: true })
        return
      }
      if (!live(g) || draining) return
      if (type === 'drain') {
        draining = true
        vad.flush()
        segments()
        release()
        drained()
        return
      }
      if (type !== 'pcm' || !samples.length) return
      if (id !== undefined) onsetId = id
      cursor += samples.length
      listen(samples)
      vad.acceptWaveform(samples)
      if (pending && vad.isDetected()) extend()
      segments()
    },
  )
}
