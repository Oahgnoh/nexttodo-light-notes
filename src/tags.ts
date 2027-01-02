import type { Nt } from '@nexttodo/plugin'

export const catalogKey = 'tags'
export const colors = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown', 'gray'] as const
export type Preset = typeof colors[number]
export type Color = Preset | 'default' | `#${string}`
export type Tag = { id: string; name: string; color: Color; parentId?: string }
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
  const items: Tag[] = []
  for (const tag of c.items) {
    if (!tag || typeof tag.id !== 'string' || !tag.id || ids.has(tag.id) || typeof tag.name !== 'string'
        || !tag.name.trim() || tag.name.length > nameLimit || names.has(nameKey(tag.name))
        || (!validColors.has(tag.color) && !isCustomColor(tag.color))) throw new Error('invalid_tags')
    ids.add(tag.id)
    names.add(nameKey(tag.name))
    // Preserve catalog order and ignore the free-form groups from v1.13.
    const item: Tag = { id: tag.id, name: tag.name, color: tag.color }
    if (tag.parentId !== undefined) item.parentId = tag.parentId
    items.push(item)
  }
  // Parents can appear after their children. Only live roots are valid targets;
  // this also rules out self-links, cycles and any third level.
  const roots = new Set(items.filter(t => t.parentId === undefined).map(t => t.id))
  if (items.some(t => t.parentId !== undefined && !roots.has(t.parentId))) throw new Error('invalid_tags')
  return { items, removed: c.removed }
}

export function sameIds(a: string[] = [], b: string[] = []) {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

export function sameCatalog(a: Catalog, b: Catalog) {
  return sameIds(a.removed, b.removed) && a.items.length === b.items.length && a.items.every((tag, i) => {
    const other = b.items[i]
    return tag.id === other.id && tag.name === other.name && tag.color === other.color && tag.parentId === other.parentId
  })
}

export function deleteTags(catalog: Catalog, ids: Set<string>): Catalog {
  const removed = catalog.items.filter(t => ids.has(t.id)).map(t => t.id)
  const items = catalog.items.filter(t => !ids.has(t.id)).map(tag => {
    if (!tag.parentId || !ids.has(tag.parentId)) return tag
    const child = { ...tag }
    delete child.parentId
    return child
  })
  return { items, removed: [...catalog.removed, ...removed] }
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

export function visibleTags(tags: Tag[], ids: readonly string[] = []) {
  const byId = new Map(tags.map(tag => [tag.id, tag]))
  return ids.flatMap(id => {
    const tag = byId.get(id)
    return tag ? [tag] : []
  })
}

export function cleanTags<T extends Tagged>(note: T, catalog: Catalog) {
  if (!note.tagIds || !catalog.removed.length) return note
  const removed = new Set(catalog.removed)
  return withTags(note, note.tagIds.filter(id => !removed.has(id)))
}

/** Preserve the order within each level. A child search keeps its parent for context. */
export function tagGroups(tags: Tag[], query = '') {
  const key = nameKey(query)
  const groups = new Map<string, { tag: Tag; children: Tag[] }>()
  for (const tag of tags) {
    if (!tag.parentId) groups.set(tag.id, { tag, children: [] })
  }
  for (const tag of tags) {
    if (tag.parentId) groups.get(tag.parentId)?.children.push(tag)
  }
  const result = [...groups.values()]
  if (!key) return result
  return result.filter(group => {
    if (nameKey(group.tag.name).includes(key)) return true
    group.children = group.children.filter(t => nameKey(t.name).includes(key))
    return group.children.length > 0
  })
}

export function tagPickerSections(tags: Tag[], query = '') {
  const independent: Tag[] = []
  const families: { tag: Tag; children: Tag[] }[] = []
  for (const group of tagGroups(tags, query)) {
    if (group.children.length) families.push(group)
    else independent.push(group.tag)
  }
  return { independent, families }
}

export function tagIndex(tags: Tag[], notes: Iterable<Tagged>) {
  const byId = new Map(tags.map(tag => [tag.id, tag]))
  const counts = new Map(tags.map(tag => [tag.id, 0]))
  // undefined means all, the empty ID means no visible tags.
  counts.set('', 0)
  // Inherited IDs exist only for filtering, never for rendering or saving a note.
  const visible = (note: Tagged) => visibleTags(tags, note.tagIds).map(tag => tag.id)
  for (const note of notes) {
    const ids = new Set<string>()
    for (const id of visible(note)) {
      ids.add(id)
      const parent = byId.get(id)!.parentId
      if (parent) ids.add(parent)
    }
    if (!ids.size) ids.add('')
    for (const id of ids) counts.set(id, counts.get(id)! + 1)
  }
  const sorted = tags.slice().sort((a, b) => counts.get(b.id)! - counts.get(a.id)! || a.name.localeCompare(b.name))
  const matches = (note: Tagged, id?: string) => id === undefined || (id
    ? visible(note).some(assigned => assigned === id || byId.get(assigned)!.parentId === id)
    : !visible(note).length)
  return { byId, counts, sorted, visible, matches }
}
