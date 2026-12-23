import { test } from 'node:test'
import assert from 'node:assert/strict'
import { win32 } from 'node:path'
import { labelForApp, appPath } from '../desktop/ravero.mjs'
test('Chrome command accepts direct and wake forms and rejects chained input', () => {
  for (const prompt of [
    'open chrome',
    'Jarvis, open Google Chrome.',
    'hey jarvis launch chrome browser',
    'start Chrome please',
  ])
    assert.equal(labelForApp(prompt), 'chrome')
  for (const prompt of [
    'open chrome --flag',
    'open chrome and type',
    'open chrome & calc',
    'open chrome.exe',
    'open chrome https://example.org',
  ])
    assert.equal(labelForApp(prompt), undefined)
})
test('Windows path selection handles both system and per-user installs', () => {
  const env = { ProgramFiles: 'C:\\Apps', LOCALAPPDATA: 'D:\\Local' }
  assert.equal(
    appPath('chrome', env, () => true, win32.join),
    'C:\\Apps\\Google\\Chrome\\Application\\chrome.exe',
  )
  assert.equal(
    appPath('chrome', env, (p) => p.startsWith('D:'), win32.join),
    'D:\\Local\\Google\\Chrome\\Application\\chrome.exe',
  )
  assert.equal(
    appPath('chrome', env, () => false, win32.join),
    undefined,
  )
  assert.equal(
    appPath('other', env, () => true, win32.join),
    undefined,
  )
})
