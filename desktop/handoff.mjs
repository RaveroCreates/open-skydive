// One routing decision per inference. Never retry a dispatched action or a partial stream.
export class Handoff {
  constructor(key = '', now = Date.now) {
    this.key = key
    this.now = now
    this.until = 0
    this.failures = 0
    this.probing = false
    this.active = 'Codex'
    this.notify = () => {}
    this.reset = 0
    this.percent = null
  }
  limits(data) {
    const windows = [data?.primary, data?.secondary].filter((w) =>
      Number.isFinite(w?.usedPercent),
    )
    if (!windows.length) return
    this.percent = Math.max(
      0,
      100 - Math.max(...windows.map((w) => w.usedPercent)),
    )
    const reset = Math.max(
      0,
      ...windows
        .filter((w) => w.usedPercent >= 100)
        .map((w) => Number(w.resetsAt) || 0)
        .map((t) => (t < 1e12 ? t * 1000 : t)),
    )
    if (reset > this.now()) {
      this.reset = reset
      if (this.until) this.until = reset
    } else if (this.percent > 0) this.reset = 0
  }
  report(note = '') {
    if (!this.key) return
    this.notify({
      note,
      model: this.active,
      until: this.until,
      percent: this.percent,
    })
  }
  trace({ model, status }) {
    if (!this.key) return
    const name = model.split('/').at(-1)
    if (status >= 200 && status < 300) {
      const changed = this.active !== name
      this.active = name
      this.report(changed ? 'Switched to ' + name : '')
    } else if (status === 429 || status >= 500 || status === 'network')
      this.report(name + ' unavailable · trying next model')
  }
  async run(primary, backup, signal) {
    signal?.throwIfAborted()
    if (!this.key) return primary()
    const secondary = async () => {
      try {
        return await backup(this.key)
      } catch (err) {
        if (!signal?.aborted)
          this.report('Munito unavailable · check quota or key')
        throw err
      }
    }
    if (this.until > this.now() || this.probing) return secondary()
    const retry = this.until > 0
    if (retry) {
      this.probing = true
      this.report('Checking Codex availability')
    }
    try {
      const value = await primary()
      signal?.throwIfAborted()
      this.failures = 0
      this.until = 0
      if (retry && this.percent === 0) this.percent = null
      this.active = 'Codex'
      this.report(retry ? 'Back on Codex' : '')
      return value
    } catch (err) {
      signal?.throwIfAborted()
      if (err?.code !== 'codexQuota') throw err
      const now = this.now()
      this.until =
        this.reset > now
          ? this.reset
          : now + Math.min(900000, 60000 * 2 ** Math.min(4, this.failures++))
      this.report('Codex limit · switching to Munito')
    } finally {
      if (retry) this.probing = false
    }
    signal?.throwIfAborted()
    return secondary()
  }
}
export const handoff = new Handoff(
  process.env.RAVERO_AUTO === '1' ? process.env.RAVERO_MUNITO_KEY?.trim() : '',
)
delete process.env.RAVERO_MUNITO_KEY
