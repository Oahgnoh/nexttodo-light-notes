import type { Nt } from '@nexttodo/plugin'
import { catalogKey, cleanTags, emptyCatalog, parseCatalog, sameCatalog, sameIds, saveCatalog, validIds, withTags, type Catalog, type Tagged } from './tags.ts'

export type Note = Tagged & { id: string; title: string; body: string; starred: boolean; updated: number }
const prefix = 'note:'
const KB = 1024
const MB = KB * KB
export const STORAGE_LIMIT = 5 * MB
const encoder = new TextEncoder()

export type CapacityLevel = 'ok' | 'warning' | 'critical'

export function utf8Bytes(text: string) {
  return encoder.encode(text).byteLength
}

// NextTodo PluginData::size: UTF-8 key + compact JSON.
function entryBytes(key: string, value: unknown) {
  return utf8Bytes(key) + utf8Bytes(JSON.stringify(value))
}

export function noteStorageBytes(note: Note) {
  return entryBytes(prefix + note.id, note)
}

export function storageBytes(notes: Iterable<Note>) {
  let total = 0
  for (const note of notes) total += noteStorageBytes(note)
  return total
}

export function formatStorageBytes(bytes: number) {
  if (bytes < KB) return `${bytes} B`
  if (bytes < MB) return `${Math.floor(bytes * 10 / KB) / 10} KB`
  return `${Math.floor(bytes * 100 / MB) / 100} MB`
}

export function capacityLevel(bytes: number): CapacityLevel {
  if (bytes >= STORAGE_LIMIT * .95) return 'critical'
  if (bytes >= STORAGE_LIMIT * .8) return 'warning'
  return 'ok'
}

export type ExportEntry = { name: string; data: string }

function safeFilePart(text: string) {
  // Leave room for the numeric prefix and extension on 255-byte file systems.
  const bytes = new Uint8Array(220)
  const { read } = encoder.encodeInto(text.trim(), bytes)
  return text.trim().slice(0, read).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/g, '') || 'note'
}

export function noteMarkdown(note: Note) {
  return note.title.trim() ? `# ${note.title}\n\n${note.body}` : note.body
}

/** A quick note has no file side effects; its body is stored exactly as written. */
export function quickNote(id: string, title: string, body: string, updated = Date.now()): Note | undefined {
  const heading = title.trim()
  if (!heading && !body.trim()) return
  return { id, title: heading, body, starred: false, updated }
}

export function exportEntries(notes: Iterable<Note>, catalog = emptyCatalog()): ExportEntry[] {
  const orderedNotes = Array.from(notes).sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id))
  const entries = orderedNotes.map((note, index) => {
    const label = safeFilePart(noteSummary(note).title)
    const { tagIds } = cleanTags(note, catalog)
    const metadata = JSON.stringify({ id: note.id, title: note.title, updated: note.updated, starred: note.starred, tagIds })
      .replace(/--/g, '\\u002d\\u002d')
    return {
      name: `${String(index + 1).padStart(3, '0')}-${label}.md`,
      data: `<!-- light-notes ${metadata} -->\n${noteMarkdown(note)}`,
    }
  })
  if (!entries.length) entries.push({ name: 'README.md', data: '# Light Notes backup\n\nNo notes were stored.\n' })
  if (catalog.items.length) entries.push({ name: 'tags.json', data: JSON.stringify(catalog.items) })
  return entries
}

export function mergedExport(notes: Iterable<Note>, catalog = emptyCatalog()) {
  const entries = exportEntries(notes, catalog)
  return entries.map(entry => entry.name === 'tags.json'
    ? `<!-- light-notes-tags ${entry.data.replace(/--/g, '\\u002d\\u002d')} -->`
    : `## ${entry.name}\n\n${entry.data}`).join('\n\n') + '\n'
}

function crc32(data: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function word(value: number) {
  const bytes = new Uint8Array(2)
  new DataView(bytes.buffer).setUint16(0, value, true)
  return bytes
}

function dword(value: number) {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value >>> 0, true)
  return bytes
}

/** Small dependency-free ZIP writer; entries are UTF-8 and stored without compression. */
export function zipEntries(entries: ExportEntry[]) {
  const local: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const name = encoder.encode(entry.name)
    const data = encoder.encode(entry.data)
    const crc = crc32(data)
    const header = new Uint8Array([
      ...dword(0x04034b50), ...word(20), ...word(0x800), ...word(0), ...word(0), ...word(33),
      ...dword(crc), ...dword(data.byteLength), ...dword(data.byteLength), ...word(name.byteLength), ...word(0),
    ])
    local.push(header, name, data)
    const centralHeader = new Uint8Array([
      ...dword(0x02014b50), ...word(20), ...word(20), ...word(0x800), ...word(0), ...word(0), ...word(33),
      ...dword(crc), ...dword(data.byteLength), ...dword(data.byteLength), ...word(name.byteLength), ...word(0),
      ...word(0), ...word(0), ...word(0), ...dword(0), ...dword(offset),
    ])
    central.push(centralHeader, name)
    offset += header.byteLength + name.byteLength + data.byteLength
  }
  const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0)
  const end = new Uint8Array([
    ...dword(0x06054b50), ...word(0), ...word(0), ...word(entries.length), ...word(entries.length),
    ...dword(centralSize), ...dword(offset), ...word(0),
  ])
  const bytes = new Uint8Array(offset + centralSize + end.byteLength)
  let cursor = 0
  for (const part of [...local, ...central, end]) { bytes.set(part, cursor); cursor += part.byteLength }
  return new Blob([bytes.buffer], { type: 'application/zip' })
}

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
    .sort((a, b) => Number(b.starred) - Number(a.starred) || b.updated - a.updated || a.id.localeCompare(b.id))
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
    && (n.tagIds === undefined || validIds(n.tagIds))
    && !isNaN(new Date(n.updated!).getTime())
}

function sameNote(a: Note, b: Note | undefined) {
  return !!b && a.id === b.id && a.title === b.title && a.body === b.body && a.starred === b.starred && a.updated === b.updated
    && sameIds(a.tagIds, b.tagIds)
}

function tagsOnly(note: Note, base: Note | undefined): base is Note {
  return !!base && note.title === base.title && note.body === base.body && note.starred === base.starred
    && !sameIds(note.tagIds, base.tagIds)
}

/** One key per note. Only the current note has an editable snapshot. */
export class Notebook {
  private storage: Nt['storage']
  private revision = 0
  private pending?: Promise<void>
  private changing = new Set<string>()
  private otherBytes = 0
  private catalogBytes = 0
  catalog = emptyCatalog()
  tagError = false
  saved = new Map<string, Note>()
  current?: Note

  constructor(storage: Nt['storage']) { this.storage = storage }

  get dirty() {
    const note = this.current
    if (!note) return false
    const original = this.saved.get(note.id)
    if (!original) return !!(note.title.trim() || note.body.trim())
    return note.title !== original.title || note.body !== original.body || note.starred !== original.starred
      || !sameIds(note.tagIds, original.tagIds)
  }

  async refresh() {
    const revision = ++this.revision
    const keys = await this.storage.keys()
    const result = new Map<string, Note>()
    let otherBytes = 0
    let catalog = emptyCatalog(), catalogBytes = 0, tagError = false
    for (let i = 0; i < keys.length; i += 32) {
      if (revision !== this.revision) return false
      await Promise.all(keys.slice(i, i + 32).map(async key => {
        const value = await this.storage.get(key)
        if (key === catalogKey) {
          if (value !== undefined) catalogBytes = entryBytes(key, value)
          try { catalog = parseCatalog(value) } catch { tagError = true }
        } else if (isNote(value, key)) result.set(value.id, value)
        else if (value !== undefined) otherBytes += entryBytes(key, value)
      }))
    }
    // Do not replace text being typed, or accept a read begun before a write.
    if (revision !== this.revision || this.pending || this.changing.size) return false
    if (this.current && tagsOnly(this.current, this.saved.get(this.current.id))) {
      // Don't silently reclassify a pending metadata edit as a body edit after sync.
      const original = this.saved.get(this.current.id)!
      if (!sameNote(original, result.get(original.id))) return false
    }
    if (this.current && !this.dirty && this.saved.has(this.current.id)) {
      this.current = result.get(this.current.id)
    }
    this.saved = result
    this.otherBytes = otherBytes
    this.catalog = catalog
    this.catalogBytes = catalogBytes
    this.tagError = tagError
    return true
  }

  async updateCatalog(expected: Catalog, next: Catalog) {
    if (this.tagError || this.changing.has(catalogKey) || !sameCatalog(expected, this.catalog)) throw new Error('tag_conflict')
    this.changing.add(catalogKey)
    try {
      await saveCatalog(this.storage, expected, next)
      if (sameCatalog(expected, next)) return
      this.revision++
      this.catalog = next
      this.catalogBytes = entryBytes(catalogKey, next)
    } finally { this.changing.delete(catalogKey) }
  }

  setTags(ids: string[]) {
    if (this.current) this.current = withTags(this.current, ids)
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
    const snapshot = cleanTags({ ...note, starred }, this.catalog)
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
      const snapshot = cleanTags(this.current, this.catalog)
      this.current = snapshot
      const base = this.saved.get(snapshot.id)
      if (tagsOnly(snapshot, base)) {
        const key = prefix + snapshot.id
        const stored = await this.storage.get(key)
        if (!isNote(stored, key) || !sameNote(base, stored)) throw new Error('note_conflict')
        if (snapshot !== this.current) continue
      }
      await this.storage.set(prefix + snapshot.id, snapshot)
      this.revision++
      this.saved.set(snapshot.id, snapshot)
      // If more text arrived during the write, persist the latest snapshot next.
    }
  }

  async discard(draft: Note) {
    // A write already sent may still succeed. Never remove the stored version.
    await this.pending?.catch(() => {})
    if (this.current === draft) this.current = this.saved.get(draft.id)
  }

  async remove(id = this.current?.id, confirmed?: Note) {
    if (!id || this.changing.has(id)) return
    this.changing.add(id)
    try {
      if (this.current?.id === id) await this.pending
      const snapshot = this.saved.get(id)
      if (!snapshot) return
      const key = prefix + id
      const stored = await this.storage.get(key)
      // The confirmation may have been open during a sync or a save.
      if ((confirmed && !sameNote(confirmed, snapshot)) || !isNote(stored, key) || !sameNote(snapshot, stored)
          || (this.current?.id === id && this.dirty)) throw new Error('delete_conflict')
      const active = this.current
      await this.storage.remove(key)
      this.revision++
      // A failed read after the write is ambiguous. Keep the original available
      // for manual recovery instead of reporting either a deletion or a rollback.
      let after
      try { after = await this.storage.get(key) } catch { throw new Error('delete_unverified') }
      if (after !== undefined) throw new Error('delete_conflict')
       this.saved.delete(id)
       if (this.current?.id === id && this.current === active) this.current = undefined
    } finally { this.changing.delete(id) }
  }

  private async readAll() {
    const all = await this.storage.keys()
    const catalog = all.includes(catalogKey) ? parseCatalog(await this.storage.get(catalogKey)) : emptyCatalog()
    if (!sameCatalog(this.catalog, catalog)) throw new Error('storage_changed')
    const keys = all.filter(key => key.startsWith(prefix)).sort()
    const result = new Map<string, Note>()
    for (let i = 0; i < keys.length; i += 32) {
      await Promise.all(keys.slice(i, i + 32).map(async key => {
        const value = await this.storage.get(key)
        if (!isNote(value, key)) throw new Error('invalid_note')
        result.set(value.id, { ...value })
      }))
    }
    if (result.size !== keys.length) throw new Error('invalid_note')
    return result
  }

  /** Read a stable, complete store snapshot for an explicit backup request. */
  async snapshot() {
    await this.pending
    const catalog = this.catalog
    if (this.dirty || this.changing.size) throw new Error('storage_changed')
    const first = await this.readAll()
    const second = await this.readAll()
    // Two matching reads are not enough if both silently omitted a known note.
    if (!sameCatalog(catalog, this.catalog) || this.dirty || this.pending || this.changing.size || first.size !== second.size || first.size !== this.saved.size) {
      throw new Error('storage_changed')
    }
    const known = new Set([...catalog.items.map(t => t.id), ...catalog.removed])
    for (const [id, note] of first) {
      if (note.tagIds?.some(tag => !known.has(tag))) throw new Error('storage_changed')
      if (!sameNote(note, second.get(id)) || !sameNote(note, this.saved.get(id))) throw new Error('storage_changed')
    }
    return [...second.values()]
  }

  estimateBytes() {
    return this.otherBytes + this.catalogBytes + storageBytes(this.saved.values())
  }
}
