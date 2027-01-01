import type { Nt } from '@nexttodo/plugin'

export const catalogKey = 'tags'
export const colors = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'gray'] as const
export type Preset = typeof colors[number]
export type Color = Preset | 'default' | `#${string}`
export type Tag = { id: string; name: string; color: Color; group?: string }
export function isCustomColor(value: unknown): value is `#${string}` {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}
const validColors = new Set<string>(['default', ...colors])
// A missing tag may simply be late arriving from another device. Only an explicit
// deletion authorizes removing the ID from a note on its next normal write.
export type Catalog = { items: Tag[]; removed: string[] }
export const emptyCatalog = (): Catalog => ({ items: [], removed: [] })
export const nameKey = (name: string) => name.trim().normalize('NFC').toLowerCase()
export const nameLimit = 32
export const tagName = (text: string) => text.trim().replace(/^#/, '').trim()
export const tagTitle = (name: string) => name.startsWith('#') ? name : '#' + name
export type Tagged = { tagIds?: string[] }

export function validIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(id => typeof id === 'string' && !!id) && new Set(ids).size === ids.length
}

export function parseCatalog(value: unknown): Catalog {
  if (value === undefined) return emptyCatalog()
  const c = value as Catalog
  if (!c || !Array.isArray(c.items) || !validIds(c.removed)) throw new Error('invalid_tags')
  const ids = new Set(c.removed)
  const names = new Set<string>()
  for (const tag of c.items) {
    if (!tag || typeof tag.id !== 'string' || !tag.id || ids.has(tag.id) || typeof tag.name !== 'string'
        || !tag.name.trim() || tag.name.length > nameLimit || names.has(nameKey(tag.name))
        || (tag.group !== undefined && (typeof tag.group !== 'string' || !tag.group.trim() || tag.group.length > nameLimit))
        || (!validColors.has(tag.color) && !isCustomColor(tag.color))) throw new Error('invalid_tags')
    ids.add(tag.id)
    names.add(nameKey(tag.name))
  }
  return c
}

export function sameIds(a: string[] = [], b: string[] = []) {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

export function sameCatalog(a: Catalog, b: Catalog) {
  return sameIds(a.removed, b.removed) && a.items.length === b.items.length && a.items.every((tag, i) => {
    const other = b.items[i]
    return tag.id === other.id && tag.name === other.name && tag.color === other.color && tag.group === other.group
  })
}

export function deleteTags(catalog: Catalog, ids: Set<string>): Catalog {
  const removed = catalog.items.filter(t => ids.has(t.id)).map(t => t.id)
  return { items: catalog.items.filter(t => !ids.has(t.id)), removed: [...catalog.removed, ...removed] }
}

// A group exists while it has members. Preserve tag IDs and the order within each group.
export function groupedTags(items: Tag[]) {
  const groups = new Map<string, Tag[]>()
  const loose: Tag[] = []
  for (const tag of items) {
    if (!tag.group) { loose.push(tag); continue }
    if (!groups.has(tag.group)) groups.set(tag.group, [])
    groups.get(tag.group)!.push(tag)
  }
  if (loose.length) groups.set('', loose)
  return groups
}

export function assignGroup(catalog: Catalog, ids: Set<string>, group: string): Catalog {
  const items = catalog.items.map(tag => {
    if (!ids.has(tag.id)) return tag
    const next = { ...tag }
    if (group) next.group = group
    else delete next.group
    return next
  })
  return { ...catalog, items }
}

export async function readCatalog(storage: Nt['storage']) {
  return parseCatalog(await storage.get(catalogKey))
}

// One write per operation, including a batch. Reject stale dialogs instead of
// silently overwriting a catalog that changed while the user was organizing it.
export async function saveCatalog(storage: Nt['storage'], expected: Catalog, next: Catalog) {
  parseCatalog(next)
  if (!sameCatalog(await readCatalog(storage), expected)) throw new Error('tag_conflict')
  if (!sameCatalog(expected, next)) await storage.set(catalogKey, next)
}

export function withTags<T extends Tagged>(note: T, ids: string[]): T {
  if (sameIds(note.tagIds, ids) && (ids.length || !note.tagIds)) return note
  const next = { ...note }
  if (ids.length) next.tagIds = [...new Set(ids)]
  else delete next.tagIds
  return next
}

export function cleanTags<T extends Tagged>(note: T, catalog: Catalog) {
  if (!note.tagIds || !catalog.removed.length) return note
  const removed = new Set(catalog.removed)
  return withTags(note, note.tagIds.filter(id => !removed.has(id)))
}

export function tagIndex(tags: Tag[], notes: Iterable<Tagged>) {
  const byId = new Map(tags.map(tag => [tag.id, tag]))
  const counts = new Map(tags.map(tag => [tag.id, 0]))
  // undefined means all, the empty ID means no visible tags.
  counts.set('', 0)
  const visible = (note: Tagged) => (note.tagIds ?? []).filter(id => byId.has(id))
  for (const note of notes) {
    const ids = visible(note)
    if (!ids.length) ids.push('')
    for (const id of ids) counts.set(id, counts.get(id)! + 1)
  }
  const sorted = tags.slice().sort((a, b) => counts.get(b.id)! - counts.get(a.id)! || a.name.localeCompare(b.name))
  const matches = (note: Tagged, id?: string) => id === undefined || (id ? visible(note).includes(id) : !visible(note).length)
  return { byId, counts, sorted, visible, matches }
}
