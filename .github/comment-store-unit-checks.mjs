import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

// Read what React would compare for each notification, without installing the session app.
const source = readFileSync(new URL('../app/shell/comments/store.ts', import.meta.url), 'utf8')
const code = stripTypeScriptTypes(source).replace("import { useSyncExternalStore } from 'react'",
  'const useSyncExternalStore = (_, getSnapshot) => getSnapshot()')
const { createStore, useStore } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
const storage = new Map()
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
} })
let save
globalThis.window = { setTimeout: fn => { save = fn } }

const store = createStore('typing')
const list = () => useStore(store)
const target = { label: 'Heading' }
const draft = text => ({ proto: 'orders', target, body: [text], tags: [] })
store.set({ mode: { kind: 'compose', target }, scope: 'orders' })
const before = list()
const typed = []
store.subscribe(() => typed.push(store.get().held))
for (const text of ['a', 'ab', 'a', '', 'かな', '仮名']) {
  const held = text ? draft(text) : null
  store.set({ held })
  assert.equal(typed.at(-1), held, 'listeners see the current draft immediately')
  assert.equal(useStore(store, 'editor').held, held, 'the composer always reads the full draft')
  assert.equal(list(), before, 'typing should not render the comment history')
}
assert.equal(typed.length, 6)
assert.equal(useStore({ get: store.get, subscribe: store.subscribe }), store.get(), 'pre-update store after hot reload')
save()
assert.deepEqual(createStore('typing').get().held, draft('仮名'), 'reload restores the last edit')

// Replies, host refreshes and navigation must invalidate the snapshot even mid-sentence.
const inbox = { batches: [{ id: 'answer', comments: [{ n: 1, reply: { text: 'Ready' } }] }] }
store.set({ inbox })
assert.equal(list().inbox, inbox)
assert.equal(list().held, null)
store.set(s => ({ held: draft('more'), replies: { ...s.replies, root: { note: draft('reply') } } }))
assert.deepEqual(list().replies.root.note, draft('reply'), 'a mixed patch still publishes its other changes')
assert.equal(list().held, null)
const answered = list()
store.set({})
assert.notEqual(list(), answered, 'host refresh')
store.set({ held: draft('final') })
store.set({ mode: { kind: 'idle' } })
assert.deepEqual(list().held, draft('final'), 'closing reveals the last edit')
store.set({ held: null })
assert.equal(list().held, null, 'discard clears the unfinished comment')
store.set({ mode: { kind: 'compose', target }, held: draft('again') })
store.set({ held: draft('newest') })
store.set({ scope: 'billing', mode: { kind: 'idle' } })
assert.deepEqual(list().held, draft('newest'), 'navigation keeps the old prototype on the draft')
const items = [{ ...list().held, id: 'added' }]
store.set({ items, held: null })
save()
assert.deepEqual(list().items, items)
assert.equal(list().held, null)
assert.deepEqual(JSON.parse(localStorage.getItem('proto-comments-typing')), { items, held: null })
for (const kind of ['pick', 'tag', 'time']) {
  store.set({ mode: { kind } })
  store.set({ held: draft(kind) })
  assert.equal(list(), store.get(), 'only the element composer filters the draft')
}
console.log('Comment store checks passed')

// Each port has a different localStorage and module instance, but the cookie belongs
// to the host. Keep both projects open to catch stale writes on return.
const nudgeSource = readFileSync(new URL('../app/shell/comments/live-nudge.ts', import.meta.url), 'utf8')
const nudgeCode = stripTypeScriptTypes(nudgeSource).replace("import { useSyncExternalStore } from 'react'", '')
let cookie = '', attributes = ''
globalThis.document = {
  get cookie() { return 'another=1; ' + cookie },
  set cookie(value) {
    cookie = value.split(';')[0]
    attributes = value.slice(cookie.length)
  },
}
const project = async port => {
  const { liveNudge } = await import(`data:text/javascript;base64,${Buffer.from(nudgeCode).toString('base64')}#${port}`)
  const local = new Map()
  return () => {
    globalThis.localStorage.getItem = key => local.get(key)
    globalThis.localStorage.setItem = (key, value) => local.set(key, value)
    return liveNudge
  }
}
const a = await project(5180), b = await project(5181)
assert.equal(a().refresh(), false)
assert.equal(b().refresh(), false)
a().sent(1)
assert.match(attributes, /; Path=\/; Max-Age=[1-9]\d*;/)
assert.doesNotMatch(attributes, /domain=/i)
b().sent(2)
a().sent(1)
a().sent(1)
assert.equal(a().isOpen(), false, 'a batch resets the streak across projects')
b().sent(1)
assert.equal(b().isOpen(), true, 'three single sends across two ports')
b().decline()
for (let i = 0; i < 9; i++) a().sent(1)
assert.equal(a().isOpen(), false, 'Not now applies to the other project')
b().sent(1)
assert.equal(b().isOpen(), true, 'offer once more after ten')
b().decline()
for (let i = 0; i < 12; i++) a().sent(1)
assert.equal(a().isOpen(), false, 'a second dismissal is final across projects')
b().setLive(true)
assert.equal(a().refresh(), true, 'a returning tab adopts automatic sending')
a().setLive(false)
assert.equal(b().refresh(), false, 'global off wins over an old local on')
for (let i = 0; i < 3; i++) b().sent(1)
assert.equal(b().isOpen(), false, 'turning off does not start the offers again')

cookie = ''
const old = await project(5182), fresh = await project(5183)
fresh().sent(1)
old()
localStorage.setItem('proto-comments-live', '1')
assert.equal(old().refresh(), true)
assert.equal(fresh().refresh(), true, 'a previous opt-in survives migration across ports')
Object.defineProperty(document, 'cookie', { get() { throw Error('blocked') }, set() { throw Error('blocked') } })
old().setLive(false)
assert.equal(old().refresh(), false, 'a blocked cookie still allows local changes')
console.log('Cross-project comment sending checks passed')
