import assert from 'node:assert/strict'
import test from 'node:test'
import { Notebook, exportEntries, mergedExport, noteMarkdown, ordered, quickNote } from '../src/notes.ts'
import { cleanTags, colors, deleteTags, emptyCatalog, parseCatalog, saveCatalog, tagGroups, tagIndex, tagName, tagPickerSections, visibleTags, withTags } from '../src/tags.ts'

const work = { id: 't1', name: '工作', color: 'blue' }
const idea = { id: 't2', name: 'Ideas', color: 'teal' }
const spare = { id: 't3', name: 'A --> B', color: 'gray' }
const tags = { items: [work, idea, spare], removed: [] }
const legacy = quickNote('a', '标题', '#工作\n\n`#Ideas`\n- [x] test', 12)
const tagged = withTags(quickNote('b', '计划', 'test', 11), ['t2', 't1'])
async function setup(catalog = tags) {
  const records = new Map([['tags', catalog], ['note:a', legacy], ['note:b', tagged]])
  const writes = []
  const storage = {
    keys: async () => [...records.keys()], get: async key => structuredClone(records.get(key)),
    set: async (key, value) => { writes.push(key); records.set(key, structuredClone(value)) },
    remove: async key => records.delete(key),
  }
  const book = new Notebook(storage)
  await book.refresh()
  book.current = book.saved.get('a')
  return { book, records, storage, writes }
}

test('old notes and literal hashtags stay untouched; tag-only changes keep dates and omit empty fields', async () => {
  const { book, writes, records } = await setup()
  assert.deepEqual(writes, [])
  assert.deepEqual(book.current, legacy)
  book.setTags(['t2', 't2', 't1'])
  assert.equal(book.dirty, true)
  await book.save()
  assert.deepEqual(records.get('note:a'), { ...legacy, tagIds: ['t2', 't1'] })
  assert.equal(noteMarkdown(book.current), noteMarkdown(legacy))
  assert.equal(book.dirty, false)
  book.setTags([])
  await book.save()
  assert.deepEqual(records.get('note:a'), legacy)
  assert.deepEqual(writes, ['note:a', 'note:a'])
  book.current = { ...legacy, id: 'blank', title: '', body: '' }
  book.setTags(['t1'])
  await book.save()
  assert.equal(records.has('note:blank'), false)
  book.change({ body: 'typed later' })
  await book.save()
  assert.deepEqual(records.get('note:blank').tagIds, ['t1'])
})

test('counts use assigned IDs only; combine exact filters, untagged and text search', () => {
  const extra = { ...withTags(legacy, ['t1']), id: 'c', starred: true }
  const missing = { ...withTags(legacy, ['missing']), id: 'd' }
  const notes = [legacy, tagged, extra, missing]
  const index = tagIndex(tags.items, notes)
  assert.deepEqual([...index.counts.values()], [2, 1, 0, 2])
  const results = (tag, q) => ordered(notes, q).filter(n => index.matches(n, tag)).map(n => n.id)
  assert.deepEqual(results('t1', 'TEST'), ['c', 'b'])
  assert.deepEqual(results('t1', '计划'), ['b'])
  assert.deepEqual(results('', '#工作'), ['a', 'd'])
  assert.deepEqual(results(undefined, ''), ['c', 'a', 'd', 'b'])
  assert.deepEqual(results('t3', ''), [])
})

const safety = { id: 's', name: '安全', color: 'red' }
const water = { id: 'w', name: '防溺水', color: 'blue', parentId: 's' }
const road = { id: 'r', name: '交通安全', color: 'orange', parentId: 's' }
const hierarchy = [water, work, safety, road]

test('parent totals count distinct notes, children match exactly and inherited tags never become badges', () => {
  const notes = [['s'], ['w'], ['r'], ['r', 'w'], ['w', 's', 'r'], ['t1'], ['missing'], []]
    .map((ids, i) => withTags(quickNote(String(i), '标题', i % 2 ? '通知' : '活动', i), ids))
  const index = tagIndex(hierarchy, notes)
  const results = (id, q) => ordered(notes, q).filter(note => index.matches(note, id)).map(n => n.id)
  assert.deepEqual(results('s'), ['4', '3', '2', '1', '0'])
  assert.deepEqual(results('s', '通知'), ['3', '1'])
  assert.deepEqual(results('w'), ['4', '3', '1'])
  assert.deepEqual(results('r'), ['4', '3', '2'])
  assert.deepEqual(results(''), ['7', '6'])
  assert.deepEqual(index.visible(notes[3]), ['r', 'w'])
  assert.deepEqual(notes[1].tagIds, ['w'])
  for (const [id, count] of index.counts) assert.equal(count, results(id).length)
})

test('selected tags keep their saved order when catalog order differs', () => {
  const ordered = withTags(quickNote('order', '顺序', '内容', 1), ['r', 'w'])
  assert.deepEqual(visibleTags(hierarchy, ['r', 'w', 'missing']), [road, water])
  assert.deepEqual(visibleTags(hierarchy, ['w', 's', 'r']), [water, safety, road])
  assert.deepEqual(visibleTags(hierarchy, []), [])
  assert.deepEqual(tagIndex(hierarchy, [ordered]).visible(ordered), ['r', 'w'])
})

test('tag search finds a whole branch by parent and shows only matching children with their parent', () => {
  assert.deepEqual(tagGroups(hierarchy), [{ tag: work, children: [] }, { tag: safety, children: [water, road] }])
  assert.deepEqual(tagGroups(hierarchy, ' 安全 '), [{ tag: safety, children: [water, road] }])
  assert.deepEqual(tagGroups(hierarchy, '防'), [{ tag: safety, children: [water] }])
  assert.deepEqual(tagGroups(hierarchy, '其他'), [])
})

test('the tag picker separates standalone tags from families without changing the catalog or filter order', () => {
  const task = { ...spare, parentId: work.id }
  const trip = { id: 'trip', name: '交通', color: 'green' }
  const items = [water, safety, task, idea, road, work, trip]
  const original = structuredClone(items)
  assert.deepEqual(tagPickerSections(items), {
    independent: [idea, trip],
    families: [{ tag: safety, children: [water, road] }, { tag: work, children: [task] }],
  })
  assert.deepEqual(tagPickerSections(items, '交通'), {
    independent: [trip], families: [{ tag: safety, children: [road] }],
  })
  assert.deepEqual(items, original)
  assert.deepEqual(tagGroups(items).map(g => g.tag), [safety, idea, work, trip])
})

test('removing the last child moves its parent back into the standalone section', () => {
  const catalog = { items: hierarchy, removed: [] }
  const { items } = deleteTags(catalog, new Set(['w', 'r']))
  assert.deepEqual(tagPickerSections(items), { independent: [work, safety], families: [] })
  assert.deepEqual(tagPickerSections([]), { independent: [], families: [] })
})

test('a parent must be a live root, regardless of catalog order', async () => {
  assert.deepEqual(parseCatalog({ items: hierarchy, removed: [] }).items, hierarchy)
  const { storage, writes } = await setup()
  for (const parentId of ['gone', 'missing', '', null, 1, ['s'], 'r', 'w']) {
    const invalid = { items: [safety, water, { ...road, parentId }], removed: ['gone'] }
    assert.throws(() => parseCatalog(invalid), /invalid_tags/)
    await assert.rejects(saveCatalog(storage, tags, invalid), /invalid_tags/)
  }
  assert.throws(() => parseCatalog({ items: [{ ...safety, parentId: 'w' }, water], removed: [] }), /invalid_tags/)
  assert.deepEqual(writes, [])
})

test('reparenting changes historic results and backups without rewriting notes; stale dialogs detect moves', async () => {
  const { book, storage, records, writes } = await setup()
  const move = parentId => ({ items: [work, { ...idea, parentId }, spare], removed: [] })
  const first = move('t1'), second = move('t3')
  await book.updateCatalog(tags, first)
  await book.updateCatalog(first, second)
  await book.refresh()
  assert.deepEqual(book.catalog, second)
  assert.deepEqual(writes, ['tags', 'tags'])
  assert.deepEqual(records.get('note:b'), tagged)
  assert.equal(tagIndex(book.catalog.items, book.saved.values()).counts.get('t3'), 1)
  const notes = await book.snapshot()
  assert.deepEqual(JSON.parse(exportEntries(notes, book.catalog).at(-1).data), second.items)
  assert.deepEqual(JSON.parse(mergedExport(notes, book.catalog).match(/light-notes-tags (.*?) -->/)[1]), second.items)
  await assert.rejects(saveCatalog(storage, first, tags), /tag_conflict/)
  records.set('tags', first)
  await assert.rejects(book.snapshot(), /storage_changed/)
})

test('deleting a parent detaches surviving children; only explicitly deleted IDs are cleaned from notes', () => {
  const original = { items: hierarchy, removed: ['old'] }
  const next = deleteTags(original, new Set(['s', 'r']))
  assert.deepEqual(parseCatalog(next), { items: [{ id: 'w', name: '防溺水', color: 'blue' }, work], removed: ['old', 's', 'r'] })
  assert.deepEqual(cleanTags({ tagIds: ['w', 's', 'r'] }, next).tagIds, ['w'])
  assert.equal(original.items[0].parentId, 's')
  assert.deepEqual(deleteTags(original, new Set(['r'])).items, [water, work, safety])
})

test('rename, batch color and deletion only touch the catalog; clean confirmed deletions on later edits', async () => {
  const { book, records, writes } = await setup()
  const renamed = { items: tags.items.map(t => ({ ...t, color: 'green', name: t === work ? '事业' : t.name })), removed: [] }
  await book.updateCatalog(tags, renamed)
  assert.equal(book.catalog.items[0].name, '事业')
  const next = deleteTags(renamed, new Set(['t1', 't2']))
  await book.updateCatalog(renamed, next)
  assert.deepEqual(writes, ['tags', 'tags'])
  assert.deepEqual(records.get('note:b'), tagged)
  assert.equal(tagIndex(next.items, book.saved.values()).counts.get(''), 2)
  assert.equal(book.estimateBytes(), [...records].reduce((n, [key, v]) => n + Buffer.byteLength(key + JSON.stringify(v)), 0))
  book.current = book.saved.get('b')
  book.change({ starred: true })
  await book.save()
  assert.equal(records.get('note:b').tagIds, undefined)
  assert.equal(records.get('note:b').updated, tagged.updated)
  assert.deepEqual(cleanTags(withTags(legacy, ['t1', 'late']), next).tagIds, ['late'])
  assert.equal(cleanTags(tagged, emptyCatalog()), tagged)
})

test('v1.13 groups flatten without altering tag order, note links or deletion history', async () => {
  const old = { items: [{...work, group: '项目'}, idea, {...spare, group: '项目'}], removed: ['gone'] }
  const { book, records, writes } = await setup(old)
  assert.deepEqual(book.catalog, { items: tags.items, removed: old.removed })
  assert.deepEqual([...tagIndex(book.catalog.items, book.saved.values()).counts.values()], [1, 1, 0, 1])
  assert.deepEqual(JSON.parse(exportEntries(await book.snapshot(), book.catalog).at(-1).data), tags.items)
  assert.deepEqual(writes, [])
  assert.deepEqual(records.get('tags'), old)
  const next = { items: [{ ...work, name: '事业', color: '#50acff' }, idea, spare], removed: ['gone'] }
  await book.updateCatalog(book.catalog, next)
  assert.deepEqual(records.get('tags'), next)
  assert.deepEqual(records.get('note:b'), tagged)
  assert.deepEqual(writes, ['tags'])
})

test('host palette, neutral and custom colours survive storage and backup; invalid fields are rejected', async () => {
  const { book, records } = await setup()
  const items = [...colors, 'default', '#EeB010'].map((color, i) => ({ id: `t${i+1}`, name: `Tag ${i}`, color }))
  const next = {items, removed: []}
  await book.updateCatalog(tags, next)
  assert.deepEqual(parseCatalog(records.get('tags')), next)
  assert.deepEqual(JSON.parse(exportEntries([], next).find(e => e.name === 'tags.json').data), items)
  for (const bad of [{color:'#123'}, {color:'var(--nt-text)'}, {color:'#ffcc00;'}]) {
    assert.throws(() => parseCatalog({items:[{...idea,...bad}], removed:[]}), /invalid_tags/)
  }
  assert.equal(tagName(' # 工作 '), '工作')
  assert.equal(tagName('C#'), 'C#')
})

test('invalid catalogs cannot replace good data or hide existing notes', async () => {
  for (const bad of [null, {}, { items: [work], removed: ['t1'] }, { items: [idea, { ...work, name: ' ideas ' }], removed: [] },
    { items: [{ ...idea, color: 'unexpected' }], removed: [] }]) assert.throws(() => parseCatalog(bad), /invalid_tags/)
  const { book, writes } = await setup({ items: 'bad' })
  assert.equal(book.tagError, true)
  assert.equal(book.saved.size, 2)
  await assert.rejects(book.updateCatalog(book.catalog, tags), /tag_conflict/)
  await assert.rejects(book.snapshot(), /invalid_tags/)
  assert.deepEqual(writes, [])
})

test('catalog editing detects stale selections, storage failure and changes during export', async () => {
  const { book, records, storage, writes } = await setup()
  const changed = deleteTags(tags, new Set(['t2']))
  records.set('tags', changed)
  await assert.rejects(book.updateCatalog(tags, emptyCatalog()), /tag_conflict/)
  await assert.rejects(saveCatalog(storage, tags, tags), /tag_conflict/)
  await assert.rejects(book.snapshot(), /storage_changed/)
  await book.refresh()
  storage.set = async () => { throw new Error('quota') }
  await assert.rejects(book.updateCatalog(changed, emptyCatalog()), /quota/)
  assert.deepEqual(book.catalog, changed)
  assert.deepEqual(writes, [])
  let reads = 0
  const { get } = storage
  storage.get = async key => key === 'tags' && ++reads === 2 ? tags : get(key)
  await assert.rejects(book.snapshot(), /storage_changed/)
})

test('unsaved tag changes survive refresh and retry; a remote tag-only edit prevents stale deletion', async () => {
  const { book, storage, records } = await setup()
  const { set } = storage
  book.setTags(['t2'])
  storage.set = async () => { throw new Error('quota') }
  await assert.rejects(book.save(), /quota/)
  await book.refresh()
  assert.deepEqual(book.current.tagIds, ['t2'])
  storage.set = set
  await book.save()
  records.set('note:a', { ...legacy, tagIds: ['t1'] })
  await assert.rejects(book.remove('a', book.current), /delete_conflict/)
  await assert.rejects(book.snapshot(), /storage_changed/)
})

test('tag-only writes never restore a remotely deleted note or overwrite a newer body', async () => {
  for (const deleted of [true, false]) {
    const { book, records, writes } = await setup()
    book.setTags(['t2'])
    if (deleted) records.delete('note:a')
    else records.set('note:a', { ...legacy, body: 'new text' })
    assert.equal(await book.refresh(), false)
    await assert.rejects(book.save(), /note_conflict/)
    assert.deepEqual(writes, [])
    await book.discard(book.current)
    await book.refresh()
    assert.equal(book.current?.body, deleted ? undefined : 'new text')
  }
})

test('an incomplete catalog blocks an orphaned backup without stripping links on an ordinary save', async () => {
  const { book, records } = await setup(emptyCatalog())
  await assert.rejects(book.snapshot(), /storage_changed/)
  book.current = book.saved.get('b')
  book.change({ body: 'new' })
  await book.save()
  assert.deepEqual(records.get('note:b').tagIds, tagged.tagIds)
  records.set('tags', tags)
  await book.refresh()
  assert.equal((await book.snapshot()).length, 2)
})

test('ZIP entries and merged backup carry the catalog (including unused tags), not in ordinary Markdown', async () => {
  const { book } = await setup()
  const notes = await book.snapshot()
  const entries = exportEntries(notes, book.catalog)
  assert.deepEqual(JSON.parse(entries.at(-1).data), tags.items)
  assert.equal(entries.at(-1).name, 'tags.json')
  assert.deepEqual(JSON.parse(entries[1].data.match(/light-notes (.*?) -->/)[1]).tagIds, tagged.tagIds)
  const merged = mergedExport(notes, book.catalog)
  assert.deepEqual(JSON.parse(merged.match(/light-notes-tags (.*?) -->/)[1]), tags.items)
  assert.equal(noteMarkdown(tagged), '# 计划\n\ntest')
  const after = exportEntries(notes, deleteTags(tags, new Set(['t2'])))
  assert.deepEqual(JSON.parse(after[1].data.match(/light-notes (.*?) -->/)[1]).tagIds, ['t1'])
})
