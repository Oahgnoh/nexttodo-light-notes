import { isCustomColor, nameKey, nameLimit, tagGroups, tagName, type Catalog, type Color, type Tag } from './tags'
import { tones } from './color'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
export function paintTag(node: HTMLElement, color: Color) {
  node.dataset.color = color
  if (!isCustomColor(color)) {
    const token = color === 'default' ? 'var(--nt-text-variant)' : `var(--nt-color-${color})`
    node.style.setProperty('--tag-light', token)
    node.style.setProperty('--tag-dark', token)
    return
  }
  const { light, dark } = tones(color)
  node.style.setProperty('--tag-light', light)
  node.style.setProperty('--tag-dark', dark)
}

function el<K extends keyof HTMLElementTagNameMap>(kind: K, cls: string, text = '') {
  const node = document.createElement(kind)
  node.className = cls
  node.textContent = text
  return node
}

function button(cls: string, text: string, action: () => void) {
  const b = el('button', cls, text)
  b.type = 'button'
  b.onclick = action
  return b
}

export function icon(name: string, size: number) {
  const node = document.createElement('nt-icon')
  node.setAttribute('name', name)
  node.setAttribute('size', String(size))
  node.setAttribute('aria-hidden', 'true')
  return node
}

/** A non-interactive label for use inside a larger button or with a remove control. */
function tagBadge(tag: Tag) {
  const badge = el('span', 'tag-pill')
  paintTag(badge, tag.color)
  badge.title = tag.name
  badge.append(el('span', 'tag-name', tag.name))
  return badge
}

export function tagPill(tag: Tag, action: () => void, remove = false) {
  if (remove) {
    const token = tagBadge(tag)
    token.classList.add('tag-pill-edit')
    token.dataset.tag = tag.id
    const cross = button('tag-remove', '', action)
    const label = tr(`移除标签「${tag.name}」`, `Remove tag “${tag.name}”`)
    cross.title = label
    cross.setAttribute('aria-label', label)
    cross.append(icon('x', 13))
    token.append(cross)
    return token
  }
  const b = button('tag-pill', '', action)
  paintTag(b, tag.color)
  b.dataset.tag = tag.id
  b.title = tr(`标签「${tag.name}」`, `Tag “${tag.name}”`)
  b.append(el('span', 'tag-name', tag.name))
  return b
}

export function renderTags(container: HTMLElement, tags: Tag[], click: (id: string) => void, add?: (at: HTMLElement) => void) {
  const pills = tags.map(t => tagPill(t, () => click(t.id), !!add))
  if (add) {
    const label = tr('添加标签', 'Add tags')
    const b = button('tag-add', '', () => add(b))
    b.setAttribute('aria-label', label)
    b.setAttribute('aria-haspopup', 'dialog')
    b.setAttribute('aria-expanded', 'false')
    b.title = label
    b.append(icon('plus', 15))
    if (!tags.length) b.append(el('span', 'tag-add-label', label))
    pills.push(b)
  }
  container.hidden = !pills.length
  container.replaceChildren(...pills)
}

export type TagPickerOptions = {
  catalog: Catalog
  selected: string[]
  at: HTMLElement
  save: (expected: Catalog, next: Catalog) => Promise<void>
  onSelect: (ids: string[]) => void
}

/** A small menu anchored to the add button. Each choice is applied immediately;
 * creating a tag is one confirmed catalog write, never staged behind Done. */
export async function tagPicker(options: TagPickerOptions) {
  let catalog = options.catalog
  let selected = [...new Set(options.selected)]
  let query = ''
  let saving = false
  let active = -1
  let rows: HTMLButtonElement[] = []
  const collapsed = new Set<string>()

  const popup = el('dialog', 'tag-picker')
  popup.setAttribute('aria-label', tr('添加标签', 'Add tags'))
  const field = el('div', 'tag-picker-field')
  const search = el('input', 'tag-picker-input')
  search.type = 'text'
  search.placeholder = tr('搜索或添加标签…', 'Search or add a tag…')
  search.setAttribute('role', 'combobox')
  search.setAttribute('aria-label', search.placeholder)
  search.setAttribute('aria-autocomplete', 'list')
  search.setAttribute('aria-controls', 'tagPickerOptions')
  search.setAttribute('aria-expanded', 'true')
  search.autocomplete = 'off'
  search.spellcheck = false
  search.maxLength = nameLimit
  field.append(icon('search', 16), search)
  const list = el('div', 'tag-picker-options')
  list.id = 'tagPickerOptions'
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-multiselectable', 'true')
  const feedback = el('p', 'tag-picker-feedback')
  feedback.setAttribute('role', 'alert')
  popup.append(field, list, feedback)

  const exact = () => catalog.items.find(t => nameKey(t.name) === nameKey(query))

  function setActive(index: number) {
    active = index
    rows.forEach((row, i) => {
      row.classList.toggle('active', i === active)
      if (i === active) row.scrollIntoView({ block: 'nearest' })
    })
    if (active < 0) search.removeAttribute('aria-activedescendant')
    else search.setAttribute('aria-activedescendant', rows[active].id)
  }

  function option(tag: Tag) {
    const row = button('tag-pill tag-picker-option', '', () => toggle(tag))
    row.id = `tagPickerOption-${rows.length}`
    row.dataset.tag = tag.id
    row.setAttribute('role', 'option')
    row.tabIndex = -1
    const on = selected.includes(tag.id)
    row.setAttribute('aria-selected', String(on))
    paintTag(row, tag.color)
    row.title = tag.name
    row.append(el('span', 'tag-name', tag.name))
    if (on) {
      const cross = icon('x', 13)
      cross.classList.add('tag-picker-remove')
      row.append(cross)
    }
    rows.push(row)
    return row
  }

  function draw() {
    rows = []
    const content = document.createDocumentFragment()
    for (const { tag, children } of tagGroups(catalog.items, query)) {
      const root = option(tag)
      if (!children.length) { content.append(root); continue }
      const group = el('div', 'tag-picker-group')
      group.setAttribute('role', 'group')
      group.setAttribute('aria-label', tag.name)
      const expanded = !!query || !collapsed.has(tag.id)
      const expand = button('tag-picker-expand', '', () => {
        const scroll = list.scrollTop
        if (expanded) collapsed.add(tag.id)
        else collapsed.delete(tag.id)
        draw()
        list.scrollTop = scroll
        search.focus({ preventScroll: true })
      })
      expand.append(icon(expanded ? 'chevron-down' : 'chevron-right', 16))
      expand.setAttribute('aria-expanded', String(expanded))
      expand.setAttribute('aria-label', tr(`「${tag.name}」的子标签`, `Subtags of ${tag.name}`))
      expand.disabled = !!query
      group.append(expand, root)
      if (expanded) {
        const sub = el('div', 'tag-picker-children')
        sub.append(...children.map(option))
        group.append(sub)
      }
      content.append(group)
    }
    const text = query.trim()
    if (text && !exact()) {
      const create = button('tag-pill tag-picker-option tag-picker-create', '', () => void createTag())
      create.id = `tagPickerOption-${rows.length}`
      create.setAttribute('role', 'option')
      create.setAttribute('aria-selected', 'false')
      create.tabIndex = -1
      create.append(icon('plus', 14), el('span', 'tag-name', tr(`创建 “${text}”`, `Create “${text}”`)))
      rows.push(create)
      content.append(create)
    }
    if (!rows.length) content.append(el('p', 'tag-picker-empty', tr('还没有标签，输入名称即可创建。', 'No tags yet. Type a name to create one.')))
    list.replaceChildren(content)
    list.scrollTop = 0
    setActive(-1)
    position()
  }

  function toggle(tag: Tag) {
    if (saving) return
    selected = selected.includes(tag.id) ? selected.filter(id => id !== tag.id) : [...selected, tag.id]
    feedback.textContent = ''
    options.onSelect([...selected])
    popup.close()
  }

  async function createTag() {
    if (saving) return
    const text = query.trim()
    if (!text) return
    const same = catalog.items.find(t => nameKey(t.name) === nameKey(text))
    if (same) { toggle(same); return }
    const tag: Tag = { id: nt.id(), name: text, color: 'default' }
    const next = { ...catalog, items: [...catalog.items, tag] }
    saving = true
    feedback.textContent = ''
    popup.setAttribute('aria-busy', 'true')
    popup.inert = true
    try {
      await options.save(catalog, next)
      catalog = next
      selected = [...selected, tag.id]
    } catch (e) {
      feedback.textContent = e instanceof Error && e.message === 'tag_conflict'
        ? tr('标签已在别处更新，请关闭后重新打开。', 'Tags changed elsewhere. Close and reopen to refresh.')
        : tr('未能保存标签，请检查存储空间后重试。', 'Could not save the tag. Check storage and retry.')
      popup.inert = false
      popup.removeAttribute('aria-busy')
      saving = false
      search.focus({ preventScroll: true })
      return
    }
    popup.inert = false
    popup.removeAttribute('aria-busy')
    saving = false
    options.onSelect([...selected])
    popup.close()
  }

  search.oninput = () => {
    query = tagName(search.value)
    feedback.textContent = ''
    draw()
  }
  search.onkeydown = e => {
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!rows.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (active >= 0 && rows[active]) { rows[active].click(); return }
      const text = query.trim()
      if (!text) return
      const same = exact()
      if (same) toggle(same)
      else void createTag()
    }
  }

  const close = () => { if (!saving) popup.close() }
  const at = options.at
  function position() {
    if (!popup.open) return
    const vv = window.visualViewport
    const left = vv?.offsetLeft ?? 0
    const top = vv?.offsetTop ?? 0
    const width = vv?.width ?? innerWidth
    const height = vv?.height ?? innerHeight
    const r = at.getBoundingClientRect()
    const spaceBelow = Math.max(0, top + height - 8 - (r.bottom + 4))
    const spaceAbove = Math.max(0, r.top - 4 - (top + 8))
    popup.style.maxHeight = `${Math.max(120, Math.min(360, height - 16, Math.max(spaceBelow, spaceAbove)))}px`
    const w = popup.offsetWidth
    const h = popup.offsetHeight
    const below = h <= spaceBelow || spaceBelow >= spaceAbove
    const x = Math.max(left + 8, Math.min(r.left, left + width - w - 8))
    const y = Math.max(top + 8, Math.min(below ? r.bottom + 4 : r.top - h - 4, top + height - h - 8))
    popup.style.left = `${x}px`
    popup.style.top = `${y}px`
    popup.style.transformOrigin = `${r.left > x + w / 2 ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`
  }

  popup.oncancel = e => { e.preventDefault(); close() }
  popup.onclick = e => { if (e.target === popup) close() }
  let off: (() => void) | undefined
  draw()
  document.body.append(popup)
  try {
    popup.showModal()
    position()
    at.setAttribute('aria-expanded', 'true')
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    window.visualViewport?.addEventListener('scroll', position)
    off = nt.ui.onBack?.(close)
    await new Promise<void>(resolve => { popup.onclose = () => resolve() })
  } finally {
    at.setAttribute('aria-expanded', 'false')
    off?.()
    window.removeEventListener('resize', position)
    window.visualViewport?.removeEventListener('resize', position)
    window.visualViewport?.removeEventListener('scroll', position)
    popup.remove()
  }
}
