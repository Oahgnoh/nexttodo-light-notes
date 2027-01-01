import assert from 'node:assert/strict'
import test from 'node:test'
import { fromHSV, parseHex, rgb, toHex, toHSV, tones } from '../src/color.ts'

test('picker fields accept complete HEX values with or without # and round-trip RGB', () => {
  assert.equal(parseHex('  #Aa02ff  '), '#aa02ff')
  assert.equal(parseHex('aA02Ff'), '#aa02ff')
  for (const incomplete of ['#fff', '##abcdef', 'abcdg0', 'ffff12a', '']) assert.equal(parseHex(incomplete), undefined)
  assert.deepEqual(rgb('#aa02ff'), [170, 2, 255])
  assert.equal(toHex([0, 15, 255]), '#000fff')
})

test('hue bar covers the full spectrum and editing HSV preserves channel values', () => {
  const spectrum = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000']
  for (const [i, expected] of spectrum.entries()) assert.equal(fromHSV({ h: i * 60, s: 1, v: 1 }), expected)
  for (const r of [0, 1, 45, 127, 254, 255]) for (const g of [0, 62, 128, 255]) for (const b of [0, 33, 167, 255]) {
    const color = toHex([r, g, b])
    assert.equal(fromHSV(toHSV(color)), color)
  }
})

test('black and grey retain the last hue, and black retains saturation', () => {
  const blue = toHSV('#0000ff')
  assert.deepEqual(toHSV('#000000', blue), { h: 240, s: 1, v: 0 })
  assert.deepEqual(toHSV('#ffffff', blue), { h: 240, s: 0, v: 1 })
  assert.equal(fromHSV({ ...toHSV('#777777', blue), s: 1 }), '#000077')
})

test('swatch ticks contrast with raw colours while tag text adapts to the theme', () => {
  assert.equal(tones('#000000').tick, '#ffffff')
  assert.equal(tones('#ffffff').tick, '#171d1a')
  assert.equal(tones('#e5d513').light, '#beb10d')
  assert.equal(tones('#e5d513').dark, '#e5d513')
  assert.notEqual(tones('#000000').dark, '#000000')
})
