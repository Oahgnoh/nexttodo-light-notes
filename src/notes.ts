import type { Nt } from '@nexttodo/plugin'

export type Note = { id: string; title: string; body: string; starred: boolean; updated: number }
const prefix = 'note:'

/** Yesterday is a local calendar day, not the previous 24 hours. */
export function listDateKind(updated: number, now: Date) {
  const date = new Date(updated)
  const day = date.toDateString()
  if (day === now.toDateString()) return 'today'
  const year = now.getFullYear()
  if (day === new Date(year, now.getMonth(), now.getDate() - 1).toDateString()) return 'yesterday'
  return date.getFullYear() === year ? 'monthDay' : 'full'
}

export function ordered(notes: Iterable<Note>, query = '') {
  const q = query.trim().toLowerCase()
  return Array.from(notes)
    .filter(n => !q || n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q))
    .sort((a, b) => Number(b.starred) - Number(a.starred) || b.updated - a.updated)
}

export function snippet(text: string) {
  return text.slice(0, 320)
    .replace(/^\s*(?:#{1,6}|>|[-*+]\s+\[[x X]\]|[-*+]|\d+\.)\s+/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`~]/g, '')
    .replace(/\s+/g, ' ').trim()
}

/** Keep the match in view even when it is far beyond the first line. */
export function noteSummary(note: Pick<Note, 'title' | 'body'>, query = '') {
  const body = note.body.trimStart()
  const explicit = note.title.trim()
  const firstBreak = body.indexOf('\n')
  const title = explicit || Array.from(snippet(body.split('\n', 1)[0])).slice(0, 60).join('')
  const rest = explicit ? body : firstBreak < 0 ? '' : body.slice(firstBreak + 1)
  const key = query.trim().toLowerCase()
  const at = key && !title.toLowerCase().includes(key) ? body.toLowerCase().indexOf(key) : -1
  if (at < 0) return { title, summary: snippet(rest) }
  // Strip formatting before cropping so a checklist prefix isn't cut in half.
  const start = Math.max(body.lastIndexOf('\n', at - 1) + 1, at - 96)
  const excerpt = body.slice(start, at + 320)
  const plain = snippet(excerpt)
  const text = plain.toLowerCase().includes(key) ? plain : excerpt.trim()
  const match = text.toLowerCase().indexOf(key)
  const lead = Array.from(text.slice(0, match))
  return { title, summary: lead.length > 6 ? '…' + lead.slice(-6).join('') + text.slice(match) : text }
}

function isNote(value: unknown, key: string): value is Note {
  const n = value as Partial<Note> | undefined
  return !!n && typeof n.id === 'string' && key === prefix + n.id && typeof n.title === 'string'
    && typeof n.body === 'string' && typeof n.starred === 'boolean' && Number.isFinite(n.updated)
    && !isNaN(new Date(n.updated!).getTime())
}

/** One key per note. Only the current note has an editable snapshot. */
export class Notebook {
  private storage: Nt['storage']
  private revision = 0
  private pending?: Promise<void>
  saved = new Map<string, Note>()
  current?: Note

  constructor(storage: Nt['storage']) { this.storage = storage }

  get dirty() {
    const note = this.current
    if (!note) return false
    const original = this.saved.get(note.id)
    if (!original) return !!(note.title.trim() || note.body.trim())
    return note.title !== original.title || note.body !== original.body || note.starred !== original.starred
  }

  async refresh() {
    const revision = ++this.revision
    const keys = (await this.storage.keys()).filter(key => key.startsWith(prefix))
    const result = new Map<string, Note>()
    for (let i = 0; i < keys.length; i += 32) {
      if (revision !== this.revision) return
      await Promise.all(keys.slice(i, i + 32).map(async key => {
        const value = await this.storage.get(key)
        if (isNote(value, key)) result.set(value.id, value)
      }))
    }
    // Do not replace text being typed, or accept a read begun before a write.
    if (revision !== this.revision || this.pending) return
    if (this.current && !this.dirty && this.saved.has(this.current.id)) {
      this.current = result.get(this.current.id)
    }
    this.saved = result
  }

  change(fields: Partial<Pick<Note, 'title' | 'body' | 'starred'>>) {
    if (!this.current) return
    const updated = fields.title !== undefined || fields.body !== undefined ? Date.now() : this.current.updated
    this.current = { ...this.current, ...fields, updated }
  }

  get(id: string) {
    return this.current?.id === id ? this.current : this.saved.get(id)
  }

  // A list action must not replace the draft open in the other pane.
  async setStar(id: string, starred: boolean) {
    if (this.current?.id === id) {
      this.change({ starred })
      return this.save()
    }
    const note = this.saved.get(id)
    if (!note || note.starred === starred) return
    const snapshot = { ...note, starred }
    await this.storage.set(prefix + id, snapshot)
    this.revision++
    this.saved.set(id, snapshot)
  }

  save() {
    if (!this.pending && this.dirty) {
      this.pending = this.write().finally(() => { this.pending = undefined })
    }
    return this.pending ?? Promise.resolve()
  }

  private async write() {
    while (this.current && this.dirty) {
      const snapshot = this.current
      await this.storage.set(prefix + snapshot.id, snapshot)
      this.revision++
      this.saved.set(snapshot.id, snapshot)
      // If more text arrived during the write, persist the latest snapshot next.
    }
  }

  async remove(id = this.current?.id) {
    if (!id) return
    if (this.current?.id === id) await this.pending
    if (this.saved.has(id)) await this.storage.remove(prefix + id)
    this.revision++
    this.saved.delete(id)
    if (this.current?.id === id) this.current = undefined
  }
}
