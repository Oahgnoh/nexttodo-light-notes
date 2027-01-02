import assert from 'node:assert/strict'
import test from 'node:test'
import { FilterOrder, filterLayout, visibleFilters } from '../src/filters.ts'

test('fit the full row exactly before reserving a button, including fractional widths and every gap', () => {
  const widths = [46, 46, 82.5, 46]
  assert.equal(visibleFilters(238.5, widths, 6, 46), 4)
  assert.equal(visibleFilters(238.4, widths, 6, 46), 2)
  assert.equal(visibleFilters(150, widths, 6, 46), 2)
  assert.equal(visibleFilters(149.9, widths, 6, 46), 1)
  assert.equal(visibleFilters(94, widths, 6, 46), 0)
  assert.equal(visibleFilters(500, Array(9).fill(46), 6, 46), 9)
  assert.equal(visibleFilters(0, [], 6, 46), 0)
})

test('fit an extra two-character filter on 375px and 430px phones without shrinking the text', () => {
  const widths = Array(12).fill(44)
  // 16px insets on both sides; the chevron uses the same padding as a short tag.
  assert.deepEqual(filterLayout(375 - 32, widths, 44), { count: 6, padding: 9, gap: 35 / 6 })
  assert.deepEqual(filterLayout(390 - 32, widths, 44), { count: 6, padding: 10, gap: 6 })
  assert.deepEqual(filterLayout(430 - 32, widths, 44), { count: 7, padding: 9.25, gap: 6 })
  assert.equal(filterLayout(337.99, widths, 44).count, 5)
  assert.deepEqual(filterLayout(338, widths, 44), { count: 6, padding: 9, gap: 5 })
})

test('fit all tags before reserving a chevron and keep a short row at its natural size', () => {
  const widths = [44, 44, 57.5]
  assert.equal(filterLayout(155.49, widths, 44).count, 2)
  assert.deepEqual(filterLayout(155.5, widths, 44), { count: 3, padding: 9, gap: 5 })
  assert.deepEqual(filterLayout(160.5, widths, 44), { count: 3, padding: 9.5, gap: 6 })
  assert.deepEqual(filterLayout(500, widths, 44), { count: 3, padding: 10, gap: 6 })
})

test('increase padding before gaps and cap both when the next tag is long', () => {
  const widths = [44, 44, 44, 130, 44]
  assert.deepEqual(filterLayout(218, widths, 44), { count: 3, padding: 12, gap: 6 })
  assert.deepEqual(filterLayout(229, widths, 44), { count: 3, padding: 13, gap: 7 })
  assert.deepEqual(filterLayout(282, widths, 44), { count: 3, padding: 13, gap: 8 })
  assert.deepEqual(filterLayout(80, widths, 44), { count: 0, padding: 9, gap: 6 })
})

test('selecting, clearing and refreshing never reorders the current visit; re-entry applies recency', async () => {
  const saved = new Map()
  const storage = { get: async key => saved.get(key), set: async (key, value) => saved.set(key, structuredClone(value)) }
  const order = new FilterOrder(storage)
  await order.load()
  order.enter()
  assert.deepEqual(order.ids(['a', 'b', 'c']), ['a', 'b', 'c', ''])
  for (const id of ['c', 'a', '', 'c']) {
    order.use(id)
    assert.deepEqual(order.ids(['b', 'c', 'a']), ['a', 'b', 'c', ''])
  }
  order.enter()
  assert.deepEqual(order.ids(['b', 'a', 'c']), ['c', '', 'a', 'b'])
  const reopened = new FilterOrder(storage)
  await reopened.load()
  reopened.enter()
  assert.deepEqual(reopened.ids(['b', 'a', 'c']), ['c', '', 'a', 'b'])
  // Removing a tag and adding another during the visit keeps surviving neighbors in place.
  assert.deepEqual(reopened.ids(['d', 'b', 'c']), ['c', '', 'b', 'd'])
})

test('a child choice promotes both levels on reentry without shuffling either row during use', async () => {
  const stored = []
  const order = new FilterOrder({ get: async () => [], set: async (_, ids) => stored.push(ids) })
  await order.load()
  const all = ['work', 'road', 'safety', 'water']
  const initial = order.ids(all)
  order.use('water', 'safety')
  assert.deepEqual(stored, [['water', 'safety']])
  assert.deepEqual(order.ids(all), initial)
  order.enter()
  assert.deepEqual(order.ids(all), ['water', 'safety', 'work', 'road', ''])
  order.enter('road', 'safety')
  assert.deepEqual(order.ids(all), ['road', 'safety', 'water', 'work', ''])
})

test('ignore stale and duplicate preferences, honor a linked tag on arrival', async () => {
  const order = new FilterOrder({ get: async () => ['old', 'b', null, 'b', 1, 'c'] })
  await order.load()
  order.enter('c')
  assert.deepEqual(order.ids(['a', 'b', 'c']), ['c', 'b', 'a', ''])
})

test('device storage failures still allow filtering and returning from a note', async () => {
  const fail = async () => { throw new Error('unavailable') }
  const order = new FilterOrder({ get: fail, set: fail })
  await order.load()
  order.enter()
  order.use('b')
  assert.deepEqual(order.ids(['a', 'b']), ['a', 'b', ''])
  order.enter()
  assert.deepEqual(order.ids(['a', 'b']), ['b', 'a', ''])
})
