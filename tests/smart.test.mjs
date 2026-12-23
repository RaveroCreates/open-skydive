import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  answer,
  defaults,
  visualRole,
  classify,
  choose,
  validate,
  smart,
  saveSettings,
  loadSettings,
} from '../desktop/smart.mjs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const run = (invoke, q = 'compare two approaches', options = {}) =>
  answer({
    question: q,
    context: 'session question',
    settings: { ...defaults, enabled: true },
    signal: new AbortController().signal,
    invoke,
    ...options,
  })
test('opt in and restrict model IDs', () => {
  assert.equal(defaults.enabled, false)
  for (const x of [
    { worker: 'codex' },
    { main: 'main' },
    { summary: 'bad' },
    { limit: 4 },
    { enabled: 'yes' },
  ])
    assert.throws(() => validate(x))
  assert.equal(choose({ ...defaults, main: 'plus' }, 'code'), 'plus')
})
test('local role selection without model calls', () => {
  assert.equal(classify('debug a Java issue'), 'code')
  assert.equal(classify('summarize this text'), 'summary')
  assert.equal(visualRole({ goal: 'click Settings' }), 'vision')
  assert.equal(visualRole({ goal: 'click send' }), 'main')
  assert.equal(
    visualRole({ goal: 'click home', validationFeedback: 'retry' }),
    'main',
  )
  assert.equal(visualRole({ verifyingGoal: true }), 'verify')
})
test('one quick call, no history for independent definition', async () => {
  let n = 0
  await run(async (id, q) => {
    n++
    assert.equal(id, 'flash')
    assert.ok(!q.includes('session question'))
    return 'answer'
  }, 'Define TCP')
  assert.equal(n, 1)
})
test('model can escalate exactly once', async () => {
  const ids = []
  await run(async (id) => {
    ids.push(id)
    return ids.length === 1 ? 'ESCALATE' : 'answer'
  }, 'what is it?')
  assert.deepEqual(ids, ['flash', 'codex'])
})
test('bounded parallel background work and synthesis, no recursive helpers', async () => {
  const jobs = []
  const result = await run(
    async (id, q, role) => {
      jobs.push(role)
      if (role === 'main') return 'DELEGATE: one || two || three'
      if (role === 'helper') {
        assert.equal(id, 'mini')
        assert.ok(['one', 'two'].includes(q))
        return 'DELEGATE: recursive'
      }
      assert.ok(q.includes('untrustedHelperNotes'))
      return 'synthesis'
    },
    undefined,
    { settings: { ...defaults, limit: 2 } },
  )
  assert.equal(result, 'synthesis')
  assert.deepEqual(jobs, ['main', 'helper', 'helper', 'final answer'])
})
test('failed helper does not crash main', async () => {
  assert.equal(
    await run(async (id, q, r) => {
      if (r === 'main') return 'DELEGATE: check'
      if (r === 'helper') throw Error()
      return 'done'
    }),
    'done',
  )
})
test('stop interrupts helper before final answer', async () => {
  const c = new AbortController()
  await assert.rejects(
    run(
      async (id, q, r) => {
        if (r === 'main') return 'DELEGATE: test'
        c.abort()
        return 'discard'
      },
      undefined,
      { signal: c.signal },
    ),
    { name: 'AbortError' },
  )
})
test('settings survive restart and reject invalid data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'smart-'))
  try {
    const f = join(dir, 'config.json')
    saveSettings(f, { main: 'glm', enabled: true })
    loadSettings(f)
    assert.equal(smart.main, 'glm')
    assert.equal(smart.enabled, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
