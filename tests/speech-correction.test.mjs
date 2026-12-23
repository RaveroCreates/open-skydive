import { test } from 'node:test'
import assert from 'node:assert/strict'
import { speechCommand, wakeListener, labelForApp } from '../desktop/ravero.mjs'

test('handles wake variations with the same matcher for arbitrary names', () => {
  for (const word of [
    'jabvi',
    'jarvsi',
    'Jar vis',
    'jar vice',
    'javis',
    'Jaarvis',
    'jarviss',
    'Jarvis',
  ]) {
    const result = speechCommand('Hey, ' + word + ', open Google Chrome!')
    assert.ok(result.addressed, word)
    assert.equal(labelForApp(result.command), 'chrome')
  }
  assert.ok(speechCommand('Ravro open chrome', 'Ravero').addressed)
  assert.equal(speechCommand('jabvi open chrome', 'Ravero').addressed, false)
})
test('small transcription errors in app names are local only', () => {
  for (const [raw, expected] of [
    ['open krome', 'chrome'],
    ['start google crome', 'chrome'],
    ['open note pad', 'notepad'],
    ['launch calculater', 'calculator'],
  ]) {
    const result = speechCommand(raw)
    assert.equal(labelForApp(result.command), expected)
    assert.equal(result.corrected, true)
  }
  assert.equal(labelForApp('open crome'), undefined)
})
test('background speech, near names and dangerous fuzzy wake commands are rejected', () => {
  for (const s of [
    'Java',
    'James',
    'Travis',
    'Java is',
    'jar is',
    'garden',
    'Javier',
    'the jarvis',
    'Jarvis.com',
    'JavaScript',
    'jars',
    'jar',
  ]) {
    assert.equal(speechCommand(s + ' open chrome').addressed, false, s)
  }
  for (const s of [
    'jabvi delete the file',
    'jabvi send it',
    'jabvi open chrome then click send',
    'jabvi type my password',
  ])
    assert.equal(speechCommand(s).addressed, false, s)
})
test('dictation and compound commands stay verbatim', () => {
  for (const body of [
    'type Jabvi open crome!',
    'ask who is Jabvi?',
    'write to jarvis@example.org',
    'open https://example.com',
    'open point',
    'open crome then click',
    'do not open Chrome',
    'open chrome --flag',
  ]) {
    assert.equal(speechCommand('Jarvis, ' + body).command, body)
  }
  assert.equal(
    speechCommand('jabvi ask What is TCP?').command,
    'ask What is TCP?',
  )
})
test('wake window expires, is consumed, and never sends a delayed cloud task', () => {
  let time = 0
  const hear = wakeListener(() => time)
  const speak = (s) => hear(speechCommand(s))
  assert.equal(speak('jabvi').command, '')
  assert.ok(speak('open chrome').addressed)
  assert.equal(speak('open chrome').addressed, false)
  speak('Jarvis')
  time = 5000
  assert.equal(speak('launch chrome').addressed, false)
  speak('Jarvis')
  assert.equal(speak('ask for help').addressed, false)
  assert.equal(speak('open chrome').addressed, false)
})

test('Hinglish launching and local vocabulary stay scoped to app commands', async () => {
  const { setSpeechVocabulary } = await import('../desktop/ravero.mjs')
  setSpeechVocabulary(['RaveroStudio', 'Uninstall Tool', 'Vedanta'])
  try {
    for (const phrase of [
      'Chrome kholo',
      'Chrome ko khol do',
      'Jarvis, Chrome open kar do',
      'jarvis chrome kholo',
    ]) {
      assert.equal(labelForApp(speechCommand(phrase).command), 'chrome')
    }
    assert.equal(speechCommand('open raverostudo').command, 'open RaveroStudio')
    for (const s of [
      'type raverostudo',
      'Chrome mat kholo',
      'Chrome kholo aur send karo',
      'open uninstall tool',
      'ask who uses Chrome',
      'chrome nahi kholo',
    ])
      assert.equal(speechCommand(s).command, s)
  } finally {
    setSpeechVocabulary([])
  }
})

test('only complete voice requests with corroborating app evidence can be repaired', async () => {
  const { acousticLaunch, splitWakeLaunch } = await import('../desktop/ravero.mjs')
  assert.equal(acousticLaunch('k room khola', 'chrome'), 'open chrome')
  assert.equal(acousticLaunch('calculate aur open karo', 'calculator'), 'open calculator')
  assert.equal(acousticLaunch('not pad khol do', 'notepad'), 'open notepad')
  assert.equal(splitWakeLaunch('javaspaint kholo','Jarvis'),'open paint')
  assert.equal(splitWakeLaunch('ravropaint kholo','Ravero'),'open paint')
  assert.equal(labelForApp(speechCommand('opennotepad').command),'notepad')
  for(const phrase of ['chrome mat kholo','chrome','close chrome','chrome colour','type chrome','chrome kholo aur send karo','do not open chrome','open chrome then click','chrome nahi kholo']){
    assert.equal(acousticLaunch(phrase,'chrome'),undefined,phrase)
  }
  assert.equal(acousticLaunch('not pad khol do','paint'),undefined)
  assert.equal(splitWakeLaunch('somethingpaint kholo','Jarvis'),undefined)
})
