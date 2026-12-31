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
