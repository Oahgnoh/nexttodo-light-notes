import assert from 'node:assert/strict'
import test from 'node:test'
import { canPreviewMarkdown } from '../src/editor.ts'

test('Markdown preview accepts the host limit in code points and falls back above it', () => {
  const full = '字'.repeat(19_999) + '🌱'
  assert.equal(canPreviewMarkdown(full), true)
  assert.equal(canPreviewMarkdown(full + '字'), false)
  assert.equal(canPreviewMarkdown('🌱'.repeat(20_000)), true)
  assert.equal(canPreviewMarkdown('字'.repeat(20_001)), false)
  assert.equal(canPreviewMarkdown('a'.repeat(1024 * 1024)), false)
})
