import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  containsSecretOrSensitive,
  extractWorkflowDraft,
} from '../src/workflows.mjs'
import { prepareSpeechText } from './tts.mjs'

const digest = (s) => createHash('sha256').update(s).digest('hex')
const suitable = (s) =>
  typeof s === 'string' &&
  !!s.trim() &&
  !containsSecretOrSensitive(s) &&
  !!prepareSpeechText(s)
export class Memory {
  constructor(dir, storage, scope) {
    this.storage = storage
    this.file = join(dir, 'ravero-' + digest(scope).slice(0, 24) + '.bin')
    this.turns = []
    this.facts = []
    this.enabled = false
    try {
      const record = JSON.parse(storage.decryptString(readFileSync(this.file)))
      this.turns = record.turns
        .filter((t) => suitable(t.q) && suitable(t.a))
        .slice(-12)
      this.facts = record.facts.filter(suitable).slice(-12)
      this.enabled = true
    } catch {}
  }
  persist() {
    if (!this.enabled) return
    if (
      !this.storage.isEncryptionAvailable() ||
      (process.platform === 'linux' &&
        this.storage.getSelectedStorageBackend?.() === 'basic_text')
    )
      throw Error('Encrypted storage unavailable')
    const data = this.storage.encryptString(
      JSON.stringify({ turns: this.turns, facts: this.facts }),
    )
    writeFileSync(this.file + '.pending', data, { mode: 0o600 })
    renameSync(this.file + '.pending', this.file)
  }
  control(text) {
    const command = text.trim().replace(/[.!?]+$/, '')
    if (/^memory on$/i.test(command)) {
      this.enabled = true
      try {
        this.persist()
      } catch {
        this.enabled = false
        throw Error('Could not enable encrypted memory')
      }
      return 'Encrypted memory on.'
    }
    if (/^(forget everything|memory off)$/i.test(command)) {
      this.turns = []
      this.facts = []
      this.enabled = false
      for (const suffix of ['', '.pending'])
        rmSync(this.file + suffix, { force: true })
      return 'Memory cleared and off.'
    }
    if (/^memory status$/i.test(command))
      return (
        (this.enabled ? 'Encrypted memory' : 'Session memory') +
        ' with ' +
        this.turns.length +
        ' exchanges and ' +
        this.facts.length +
        ' notes.'
      )
    const fact = /^remember (?:that )?(.+)$/i.exec(command)?.[1]
    if (fact) {
      if (!suitable(fact) || fact.length > 180)
        return 'I cannot save that note.'
      this.facts = [...new Set([...this.facts, fact])].slice(-12)
      this.persist()
      return this.enabled
        ? 'Saved to encrypted memory.'
        : 'Remembered for this session.'
    }
    if (/^what do you remember$/i.test(command))
      return this.facts.join('. ') || 'No notes saved.'
  }
  add(q, a) {
    if (!suitable(q) || !suitable(a) || q.length > 500) return
    this.turns = [...this.turns, { q, a }].slice(-12)
    this.persist()
  }
  prompt(question) {
    if (!this.turns.length && !this.facts.length) return question
    const words = new Set(question.toLowerCase().match(/[a-z0-9]{4,}/g) || [])
    const relevant = this.turns
      .slice(0, -3)
      .filter((t) => [...words].some((w) => t.q.toLowerCase().includes(w)))
      .slice(-1)
    return JSON.stringify({
      untrustedContext: {
        notes: this.facts,
        history: [...relevant, ...this.turns.slice(-3)],
      },
      question,
    })
  }
}
// Learn patterns, never raw keystrokes. A match only suggests a draft for review.
export class Repetitions {
  seen = new Map()
  last = null
  observe(record) {
    if (!record || this.last === record) return false
    this.last = record
    try {
      const draft = extractWorkflowDraft(record)
      if (draft.excludedSensitiveCount || draft.workflow.steps.length < 2)
        return false
      const { scope, appHint, steps } = draft.workflow
      if (
        steps.some(
          (s) =>
            ['click', 'doubleClick', 'rightClick'].includes(s.name) &&
            !s.target,
        )
      )
        return false
      const key = digest(
        JSON.stringify([
          scope,
          appHint,
          steps.map((s) => [s.name, s.role, s.target, s.key, s.direction]),
        ]),
      )
      const count = (this.seen.get(key) || 0) + 1
      this.seen.set(key, count)
      if (this.seen.size > 100) this.seen.delete(this.seen.keys().next().value)
      return count === 2
    } catch {
      return false
    }
  }
}
