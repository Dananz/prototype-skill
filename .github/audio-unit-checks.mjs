import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { inputs, inlineAudio, writeSounds } from '../scripts/audio.mjs'
import { fixture } from './audio-checks.mjs'

function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'audio check '))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, '01 התראה.WAV')
  writeFileSync(file, fixture(.4))
  return { folder, file }
}

test('sound variants use one exact source each and append without renumbering', t => {
  const { folder, file } = setup(t)
  const clips = inputs([file, file], undefined, { Z: 'Earlier' })
  assert.deepEqual(clips.map(c => c.id), ['AA', 'AB'])
  assert.equal(clips[0].name, '01 התראה')
  writeSounds(folder, 'tsx', clips)
  assert.deepEqual(readFileSync(join(folder, 'audio/AA.wav')), readFileSync(file))
  const page = readFileSync(join(folder, 'AA.tsx'), 'utf8')
  assert.match(page, /audio\/AA\.wav/)
  assert.doesNotMatch(page, /AB\.wav/)
  assert.throws(() => writeSounds(folder, 'tsx', clips), /already exists/)
})

test('reject invalid files, mismatched labels and unsafe gallery links', t => {
  const { folder, file } = setup(t)
  const bad = join(folder, 'bad.wav')
  writeFileSync(bad, 'not an audio file')
  assert.throws(() => inputs([file, bad]), /header/)
  assert.throws(() => inputs([file], '[]'), /names/)
  assert.throws(() => inlineAudio(inputs([file]), { inline: join(folder, 'out.html'), link: 'javascript:void(0)' }), /link/)
})

test('inline preserves bytes, escapes script terminators and omits local paths', t => {
  const { folder, file } = setup(t)
  const name = '</script><script>bad()</script>'
  const clips = inputs([file], JSON.stringify([name]))
  const html = readFileSync(inlineAudio(clips, { inline: join(folder, 'out.html'), ask: name }), 'utf8')
  assert.equal(html.match(/<\/script>/g).length, 1)
  assert.ok(!html.includes(folder))
  const encoded = html.match(/"bytes":"([^"]+)"/)[1]
  assert.deepEqual(gunzipSync(Buffer.from(encoded, 'base64')), readFileSync(file))
  writeSounds(folder, 'vue', clips)
  const vue = readFileSync(join(folder, 'A.vue'), 'utf8')
  assert.equal(vue.match(/<\/script>/g).length, 1)
})
