import assert from 'node:assert/strict'
import test from 'node:test'
import { FilterOrder, visibleFilters } from '../src/filters.ts'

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
