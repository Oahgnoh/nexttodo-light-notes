import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { Notebook, ordered, snippet, noteSummary, listDateKind, utf8Bytes, noteStorageBytes, storageBytes, capacityLevel, formatStorageBytes, STORAGE_LIMIT, exportEntries, mergedExport, zipEntries, quickNote } from '../src/notes.ts'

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

test('quick notes keep body whitespace, trim an optional title and reject whitespace-only drafts', () => {
  assert.equal(quickNote('a', '  ', ' \n\t', 10), undefined)
  const body = '\n  第一行\n- [ ] 待办  \n'
  assert.deepEqual(quickNote('a', '  临时标题  ', body, 10), {
    id: 'a', title: '临时标题', body, starred: false, updated: 10,
  })
  assert.deepEqual(quickNote('b', '只有标题', '', 11), {
    id: 'b', title: '只有标题', body: '', starred: false, updated: 11,
  })
  assert.equal(quickNote('c', '', '很长'.repeat(50000), 12).body.length, 100000)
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

test('slow saves are serialized and coalesce later edits', async () => {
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

test('delete removes the confirmed note and cannot overwrite a newer note', async () => {
  const { book, records } = fixture()
  const original = { ...book.current, title: '原题', body: '正文', starred: true, updated: 42 }
  book.current = original
  await book.save()
  records.set('note:a', { ...original, body: 'remote' })
  await assert.rejects(book.remove('a', original), /delete_conflict/)
  records.set('note:a', original)
  await book.refresh()
  await book.remove('a')
  assert.equal(records.has('note:a'), false)
})

test('capacity uses UTF-8 storage bytes', () => {
  assert.equal(utf8Bytes('😀'), 4)
  const ascii = sample('a', 'a')
  const unicode = sample('中', '😀')
  assert.ok(noteStorageBytes(unicode) > noteStorageBytes(ascii))
  assert.equal(storageBytes([ascii, unicode]), noteStorageBytes(ascii) + noteStorageBytes(unicode))
})

test('5 MB quota: warn at 4 MB and request a backup at 4.75 MB, not a byte earlier', () => {
  assert.equal(STORAGE_LIMIT, 5_242_880)
  assert.equal(capacityLevel(1_048_576), 'ok')
  assert.equal(capacityLevel(4_194_303), 'ok')
  assert.equal(capacityLevel(4_194_304), 'warning')
  assert.equal(capacityLevel(4_980_735), 'warning')
  assert.equal(capacityLevel(4_980_736), 'critical')
  assert.equal(capacityLevel(STORAGE_LIMIT), 'critical')
})

test('storage amounts switch units without rounding up to a warning or the limit', () => {
  assert.equal(formatStorageBytes(0), '0 B')
  assert.equal(formatStorageBytes(1023), '1023 B')
  assert.equal(formatStorageBytes(1536), '1.5 KB')
  assert.equal(formatStorageBytes(1_048_575), '1023.9 KB')
  assert.equal(formatStorageBytes(1_048_576), '1 MB')
  assert.equal(formatStorageBytes(4_194_303), '3.99 MB')
  assert.equal(formatStorageBytes(4_980_736), '4.75 MB')
  assert.equal(formatStorageBytes(STORAGE_LIMIT - 1), '4.99 MB')
  assert.equal(formatStorageBytes(STORAGE_LIMIT), '5 MB')
})

test('saved notes can grow past 1 MB, reload and back up at the 5 MB boundary', async () => {
  const { book, storage } = fixture()
  book.current = sample('a', '旧笔记')
  await book.save()
  const next = sample('b', '😀')
  const remaining = STORAGE_LIMIT - book.estimateBytes() - noteStorageBytes(next)
  book.current = { ...next, body: next.body + 'x'.repeat(remaining) }
  assert.equal(capacityLevel(book.estimateBytes()), 'ok')
  await book.save()
  const reloaded = new Notebook(storage)
  await reloaded.refresh()
  assert.equal(reloaded.estimateBytes(), 5_242_880)
  assert.deepEqual(await reloaded.snapshot(), [book.saved.get('a'), book.saved.get('b')])
  await reloaded.remove('b')
  assert.equal(capacityLevel(reloaded.estimateBytes()), 'ok')
})

test('backup entries preserve metadata/body, sanitize names, and produce a readable ZIP', async () => {
  const notes = [{ ...sample('a', '正文\n第二行'), title: '坏/题:?', starred: true, updated: 123 }]
  const entries = exportEntries(notes)
  assert.equal(entries.length, 1)
  assert.match(entries[0].name, /^001-坏_题__.md$/)
  assert.match(entries[0].data, /"updated":123/)
  assert.match(entries[0].data, /正文\n第二行/)
  assert.match(mergedExport(notes), /坏\/题:\?/) // content is preserved even when the filename is safe
  const bytes = new Uint8Array(await zipEntries(entries).arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04])
  assert.deepEqual([...bytes.slice(-22, -18)], [0x50, 0x4b, 0x05, 0x06])
})

test('discard and delete conflicts never remove a saved note or an unrelated draft', async () => {
  const { book, records, storage } = fixture()
  book.change({ body: 'saved' })
  await book.save()
  const saved = book.current
  book.change({ body: 'draft' })
  await assert.rejects(book.remove(), /delete_conflict/)
  const draft = book.current
  storage.set = async () => { throw new Error('quota') }
  const failed = book.save()
  await book.discard(draft)
  await assert.rejects(failed, /quota/)
  assert.equal(book.current, saved)
  assert.equal(records.get('note:a'), saved)
  records.set('note:a', sample('a', 'synced elsewhere'))
  await assert.rejects(book.remove('a', saved), /delete_conflict/)
  await book.refresh()
  await assert.rejects(book.remove('a', saved), /delete_conflict/)
  storage.remove = async () => {}
  await assert.rejects(book.remove(), /delete_conflict/)
  assert.equal(records.get('note:a').body, 'synced elsewhere')
  book.current = sample('new', 'local only')
  assert.equal(await book.remove(), undefined)
  assert.equal(book.current.body, 'local only')
  await book.discard(book.current)
  assert.equal(book.current, undefined)
  assert.equal(records.size, 1)
})

test('consecutive deletes and duplicate clicks preserve the active draft and ordering', async () => {
  const { book, records, storage } = fixture()
  const notes = [3, 1, 2].map(i => ({ ...sample(String(i), `正文 ${i}`), starred: i !== 3, updated: i }))
  for (const n of notes) records.set('note:' + n.id, n)
  await book.refresh()
  book.change({ body: 'different draft' })
  const draft = book.current
  const [, duplicate] = await Promise.all([book.remove('1'), book.remove('1')])
  assert.equal(duplicate, undefined)
  await book.remove('2')
  assert.deepEqual(ordered(book.saved.values()), [notes[0]])
  assert.equal(book.current, draft)
  assert.equal(book.dirty, true)
  assert.equal(records.has('note:a'), false)
})

test('failed readback after removal retains content without claiming verified deletion', async () => {
  const { book, storage, records } = fixture()
  book.change({ body: 'keep this text' })
  await book.save()
  storage.get = async key => {
    if (!records.has(key)) throw new Error('unavailable')
    return records.get(key)
  }
  await assert.rejects(book.remove(), /delete_unverified/)
  assert.equal(records.size, 0)
  assert.equal(book.get('a').body, 'keep this text')
})

test('capacity measures escaped JSON and non-note keys, not characters or unsaved text', async () => {
  const { book, records } = fixture()
  assert.equal(book.estimateBytes(), 0)
  const n = sample('中文', '😀\n"\\'.repeat(20000))
  records.set('note:中文', n)
  records.set('other', '记')
  await book.refresh()
  book.change({ body: 'unsaved' })
  assert.equal(book.estimateBytes(), Buffer.byteLength('note:中文' + JSON.stringify(n) + 'other"记"'))
})

test('backup requires complete matching reads and saved drafts, then recovers on retry', async () => {
  const { book, records, storage } = fixture()
  assert.deepEqual(await book.snapshot(), [])
  assert.match(mergedExport([]), /No notes/)
  book.change({ body: 'save me' })
  await assert.rejects(book.snapshot(), /storage_changed/)
  await book.save()
  const { get, keys } = storage
  storage.get = async () => { throw new Error('read failed') }
  await assert.rejects(book.snapshot(), /read failed/)
  storage.get = async () => undefined
  await assert.rejects(book.snapshot(), /invalid_note/)
  storage.get = get
  storage.keys = async () => []
  await assert.rejects(book.snapshot(), /storage_changed/)
  let reads = 0
  storage.keys = async () => ++reads === 2 ? [] : keys()
  await assert.rejects(book.snapshot(), /storage_changed/)
  storage.keys = keys
  storage.get = async key => ++reads === 4 ? sample('a', 'changed') : get(key)
  await assert.rejects(book.snapshot(), /storage_changed/)
  storage.get = get
  records.set('note:b', { id: 'b' })
  await assert.rejects(book.snapshot(), /invalid_note/)
  records.delete('note:b')
  assert.deepEqual(await book.snapshot(), [book.current])
})

test('multi-entry ZIP directory, CRC, names, exact metadata and Markdown match the whole library', async () => {
  const notes = ['a/b\n:c?', 'a/b\n:c?', '', '中文😀'.repeat(70), 'A --> B'].map((title, i) => ({
    ...sample(`${i}`, i === 2 ? '第一行\n第二行' : '**文**\r\n😀\n'.repeat(i === 3 ? 24000 : 1)),
    title, starred: i % 2 === 0, updated: 100 - i,
  }))
  const entries = exportEntries(notes)
  assert.equal(new Set(entries.map(e => e.name)).size, notes.length)
  const merged = mergedExport(notes)
  const zip = Buffer.from(await zipEntries(entries).arrayBuffer())
  let offset = zip.readUInt32LE(zip.length - 6)
  assert.equal(zip.readUInt16LE(zip.length - 12), notes.length)
  for (const [i, { name, data }] of entries.entries()) {
    assert.ok(Buffer.byteLength(name) <= 255)
    assert.doesNotMatch(name, /[\\/:*?"<>|\n\r�]/)
    assert.ok(merged.includes(data))
    const { body, ...meta } = notes[i]
    assert.deepEqual(JSON.parse(data.match(/^<!-- light-notes (.*?) -->\n/)[1]), meta)
    assert.equal(data.slice(data.indexOf('\n') + 1), (meta.title ? `# ${meta.title}\n\n` : '') + body)
    assert.equal(zip.readUInt32LE(offset), 0x02014b50)
    assert.equal(zip.readUInt16LE(offset + 8), 0x800)
    const len = zip.readUInt16LE(offset + 28)
    const local = zip.readUInt32LE(offset + 42)
    assert.equal(zip.readUInt32LE(local), 0x04034b50)
    assert.equal(zip.toString('utf8', offset + 46, offset + 46 + len), name)
    assert.equal(zip.toString('utf8', local + 30, local + 30 + len), name)
    const start = local + 30 + len
    const content = zip.subarray(start, start + zip.readUInt32LE(offset + 24))
    assert.equal(content.toString(), data)
    assert.equal(crc32(content), zip.readUInt32LE(offset + 16))
    assert.equal(crc32(content), zip.readUInt32LE(local + 14))
    offset += 46 + len
  }
  assert.equal(offset, zip.length - 22)
})
