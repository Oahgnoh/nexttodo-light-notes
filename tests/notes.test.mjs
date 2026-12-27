import assert from 'node:assert/strict'
import test from 'node:test'
import { Notebook, ordered, snippet, noteSummary, listDateKind } from '../src/notes.ts'

const sample = (id, body = '') => ({ id, title: '', body, starred: false, updated: 1 })
function fixture() {
  const records = new Map()
  const storage = {
    keys: async () => [...records.keys()], get: async key => records.get(key),
    set: async (key, value) => records.set(key, value), remove: async key => records.delete(key),
  }
  const book = new Notebook(storage)
  book.current = sample('a')
  return { book, records, storage }
}

test('a blank draft creates no record; each note has its own private key', async () => {
  const { book, records, storage } = fixture()
  await book.save()
  assert.equal(records.size, 0)
  book.change({ title: '旅行', body: '# Day 1\n- [ ] 新街口' })
  await book.save()
  book.current = sample('b', 'second')
  await book.save()
  await book.remove()
  const reloaded = new Notebook(storage)
  await reloaded.refresh()
  assert.deepEqual([...records.keys()], ['note:a'])
  assert.equal(reloaded.saved.get('a').body, '# Day 1\n- [ ] 新街口')
})

test('search title and body, with starred notes first, then newest first', () => {
  const a = { ...sample('a', 'Day 1'), starred: true }
  const b = { ...sample('b', '周末'), updated: 12, title: 'DAY 2' }
  const c = { ...sample('c', 'Day 3'), updated: 20 }
  assert.deepEqual(ordered([b, a, c], ' day '), [a, c, b])
  assert.deepEqual(ordered([b, a, c], '周末'), [b])
  assert.equal(snippet('## 清单\n- [x] **酒店**\n- [ ] [地图](https://example.com)'), '清单 酒店 地图')
})

test('list titles skip leading blanks and do not repeat the first line as a summary', () => {
  assert.deepEqual(noteSummary(sample('a', '\n  ## 旅行\r\n- [ ] 车票')), { title: '旅行', summary: '车票' })
  assert.deepEqual(noteSummary(sample('a', '只有一行')), { title: '只有一行', summary: '' })
  assert.deepEqual(noteSummary(sample('a', '  ')), { title: '', summary: '' })
  assert.deepEqual(noteSummary({ title: '只有标题', body: '' }), { title: '只有标题', summary: '' })
  const long = sample('a', '字'.repeat(120) + '\n第二行')
  assert.deepEqual(noteSummary(long), { title: '字'.repeat(60), summary: '第二行' })
  assert.equal(long.title, '')
})

test('list dates follow the local calendar across midnight, leap days and year boundaries', () => {
  const now = new Date(2028, 2, 1, 23, 50)
  assert.equal(listDateKind(+new Date(2028, 2, 1, 0, 1), now), 'today')
  assert.equal(listDateKind(+new Date(2028, 1, 29, 0, 1), now), 'yesterday')
  assert.equal(listDateKind(+new Date(2028, 1, 28, 23, 59), now), 'monthDay')
  const jan = new Date(2028, 0, 1, 0, 1)
  assert.equal(listDateKind(+new Date(2027, 11, 31, 23, 59), jan), 'yesterday')
  assert.equal(listDateKind(+new Date(2027, 11, 30, 23, 59), jan), 'full')
})

test('a body-first draft remains untitled, and adding a title preserves the entire body', async () => {
  const { book, records } = fixture()
  book.change({ body: ' \n  ' })
  await book.save()
  assert.equal(records.size, 0)
  const body = '第一次记录\n第二行'
  book.change({ body })
  await book.save()
  assert.equal(records.get('note:a').title, '')
  assert.equal(noteSummary(book.current).title, '第一次记录')
  book.change({ title: '补写的标题' })
  await book.save()
  assert.equal(records.get('note:a').body, body)
  assert.equal(noteSummary(book.current).summary, '第一次记录 第二行')
})

test('search shows matching text beyond the ordinary preview, preserving case and literal matches', () => {
  const note = sample('a', '旅行清单\n' + '记录'.repeat(300) + '\n- [ ] **Train** tickets\n[地图](https://example.org)')
  assert.equal(noteSummary(note, ' train ').summary, 'Train tickets 地图')
  assert.match(noteSummary(note, 'example.org').summary, /example\.org/)
  assert.match(noteSummary(sample('b', '😀'.repeat(90) + '目的地'), '目的地').summary, /^…😀{0,6}目的地$/u)
})

test('slow saves are serialized and coalesce later edits, including undo', async () => {
  const { book, storage } = fixture()
  const writes = []
  const gate = Promise.withResolvers()
  storage.set = async (_, note) => { writes.push(note.body); await gate.promise }
  book.change({ body: 'A' })
  const first = book.save()
  book.change({ body: 'AB' })
  book.change({ body: 'ABC' })
  const second = book.save()
  assert.deepEqual(writes, ['A'])
  gate.resolve()
  await Promise.all([first, second])
  assert.deepEqual(writes, ['A', 'ABC'])
  book.change({ body: 'ABC' })
  await book.save()
  assert.equal(writes.length, 2)
  assert.equal(book.dirty, false)
})

test('a failed save retains edits for retry and keeps the saved version', async () => {
  const { book, storage, records } = fixture()
  book.change({ body: 'before' })
  await book.save()
  const set = storage.set
  storage.set = async () => { throw new Error('quota') }
  book.change({ body: 'after' })
  await assert.rejects(book.save(), /quota/)
  await book.refresh()
  assert.equal(book.dirty, true)
  assert.equal(book.current.body, 'after')
  assert.equal(book.saved.get('a').body, 'before')
  storage.set = set
  await book.save()
  assert.equal(records.get('note:a').body, 'after')
})

test('late reads cannot overwrite successful writes; remote changes apply when idle', async () => {
  const { book, storage, records } = fixture()
  book.change({ body: 'before' })
  await book.save()
  const gate = Promise.withResolvers()
  const get = storage.get
  storage.get = async key => { const old = await get(key); await gate.promise; return old }
  const refresh = book.refresh()
  await Promise.resolve()
  book.change({ body: 'after' })
  await book.save()
  gate.resolve()
  await refresh
  assert.equal(book.current.body, 'after')
  records.set('note:a', sample('a', 'remote'))
  records.set('note:invalid', { title: 'bad' })
  records.set('foreign', {})
  await book.refresh()
  assert.equal(book.current.body, 'remote')
  assert.equal(book.saved.size, 1)
  records.delete('note:a')
  await book.refresh()
  assert.equal(book.current, undefined)
})

test('deleting while saving never recreates a removed record', async () => {
  const { book, records } = fixture()
  book.change({ body: '一' })
  const saving = book.save()
  await book.remove()
  await saving
  assert.equal(records.size, 0)
  assert.equal(book.current, undefined)
})

test('list actions operate on the requested note without switching or saving the active draft', async () => {
  const { book, records } = fixture()
  records.set('note:b', sample('b', 'other'))
  await book.refresh()
  book.change({ body: 'draft' })
  await book.setStar('b', true)
  assert.deepEqual(records.get('note:b'), { ...sample('b', 'other'), starred: true })
  await book.setStar('b', false)
  assert.equal(book.get('b').starred, false)
  await book.remove('b')
  assert.equal(book.get('b'), undefined)
  assert.equal(records.size, 0)
  assert.equal(book.current.body, 'draft')
  assert.equal(book.dirty, true)
})

test('starring the active note includes pending edits without changing its edit time', async () => {
  const { book, records } = fixture()
  book.change({ title: 'new title', body: 'draft' })
  const draft = book.current
  await book.setStar('a', true)
  assert.deepEqual(records.get('note:a'), { ...draft, starred: true })
  assert.equal(book.dirty, false)
})

test('storage failures in list actions retain the previous state and active selection', async () => {
  const { book, storage, records } = fixture()
  records.set('note:b', sample('b', 'other'))
  await book.refresh()
  storage.set = storage.remove = async () => { throw new Error('failed') }
  await assert.rejects(book.setStar('b', true), /failed/)
  await assert.rejects(book.remove('b'), /failed/)
  assert.deepEqual(book.get('b'), sample('b', 'other'))
  assert.equal(book.current.id, 'a')
})
