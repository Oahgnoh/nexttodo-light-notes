import { isCustomColor, nameKey, nameLimit, noteTagSections, tagName, type Catalog, type Color, type Tag } from './tags'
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
export function tagBadge(tag: Tag) {
  const badge = el('span', 'tag-pill')
  paintTag(badge, tag.color)
  badge.title = tag.name
  badge.append(el('span', 'tag-name', tag.name))
  return badge
}

let branchId = 0
/** Keep the subtree mounted so a second tap can reverse an in-flight transition. */
export function tagDisclosure(tag: Tag, content: HTMLElement, collapsed: Set<string>, onToggle?: () => void) {
  const panel = el('div', 'tag-disclosure')
  panel.id = `tagBranch-${++branchId}`
  const clip = el('div', 'tag-clip')
  clip.append(content)
  panel.append(clip)
  const expand = button('tag-expand', '', () => {
    if (collapsed.has(tag.id)) collapsed.delete(tag.id)
    else collapsed.add(tag.id)
    sync()
    onToggle?.()
  })
  expand.append(icon('chevron-right', 16))
  expand.setAttribute('aria-controls', panel.id)
  expand.setAttribute('aria-label', tr(`「${tag.name}」的子标签`, `Subtags of ${tag.name}`))
  function sync() {
    panel.inert = collapsed.has(tag.id)
    expand.setAttribute('aria-expanded', String(!panel.inert))
  }
  sync()
  return { expand, panel }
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

export function renderTags(container: HTMLElement, catalog: Catalog, ids: string[], click: (id: string) => void, add?: (at: HTMLElement) => void) {
  const selected = new Set(ids)
  const { independent, families } = noteTagSections(catalog.items)
  const pill = (tag: Tag) => tagPill(tag, () => click(tag.id), !!add)
  const singles = independent.filter(tag => selected.has(tag.id)).map(pill)
  const pills: HTMLElement[] = []
  for (const { tag, children } of families) {
    if (selected.has(tag.id)) pills.push(pill(tag))
    for (const child of children) {
      if (!selected.has(child.id)) continue
      const badge = pill(child)
      badge.title = `${tag.name} / ${child.name}`
      pills.push(badge)
    }
  }
  if (singles.length && pills.length) {
    const top = el('div', 'tag-field-line')
    top.append(...singles)
    pills.unshift(top)
  } else pills.unshift(...singles)
  if (add) {
    const label = tr('添加标签', 'Add tags')
    const b = button('tag-add', '', () => add(b))
    b.setAttribute('aria-label', label)
    b.setAttribute('aria-haspopup', 'dialog')
    b.setAttribute('aria-expanded', 'false')
    b.title = label
    b.append(icon('plus', 15))
    if (!pills.length) b.append(el('span', 'tag-add-label', label))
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

/** Both menus share the same anchor, back handling, search and keyboard navigation. */
function pickerMenu(at: HTMLElement, label: string, placeholder: string) {
  let active = -1
  let rows: HTMLButtonElement[] = []

  const popup = el('dialog', 'tag-picker')
  popup.setAttribute('aria-label', label)
  const field = el('div', 'tag-picker-field')
  const search = el('input', 'tag-picker-input')
  search.type = 'text'
  search.placeholder = placeholder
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
  list.setAttribute('aria-label', label)
  const feedback = el('p', 'tag-picker-feedback')
  feedback.setAttribute('role', 'alert')
  popup.append(field, list, feedback)

  function setActive(index: number) {
    rows[active]?.classList.remove('active')
    active = index
    if (active < 0) return search.removeAttribute('aria-activedescendant')
    const row = rows[active]
    row.classList.add('active')
    row.scrollIntoView({ block: 'nearest' })
    search.setAttribute('aria-activedescendant', row.id)
  }

  function updateRows() {
    setActive(-1)
    rows = [...list.querySelectorAll<HTMLButtonElement>('[role="option"]')].filter(row => !row.closest('[inert]'))
  }

  const close = () => { if (!popup.inert) popup.close() }
  function position() {
    if (!popup.open) return
    const vv = window.visualViewport
    const left = vv?.offsetLeft ?? 0
    const top = vv?.offsetTop ?? 0
    const width = vv?.width ?? innerWidth
    const height = vv?.height ?? innerHeight
    const r = at.getBoundingClientRect()
    popup.style.setProperty('--anchor-width', `${r.width}px`)
    const spaceBelow = Math.max(0, top + height - 8 - (r.bottom + 4))
    const spaceAbove = Math.max(0, r.top - 4 - (top + 8))
    popup.style.maxHeight = `${Math.max(120, Math.min(360, height - 16, Math.max(spaceBelow, spaceAbove)))}px`
    const w = popup.offsetWidth
    const h = popup.offsetHeight
    const below = spaceBelow >= spaceAbove
    const x = Math.max(left + 8, Math.min(r.left, left + width - w - 8))
    const y = Math.max(top + 8, Math.min(below ? r.bottom + 4 : r.top - h - 4, top + height - h - 8))
    popup.style.left = `${x}px`
    // Anchor the near edge even as a group expands or search results shrink.
    popup.style.top = below ? `${y}px` : 'auto'
    popup.style.bottom = below ? 'auto' : `${innerHeight - y - h}px`
    popup.style.transformOrigin = `${r.left > x + w / 2 ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`
  }

  popup.oncancel = e => { e.preventDefault(); close() }
  popup.onclick = e => { if (e.target === popup) close() }
  async function open(options: (query: string) => DocumentFragment, submit: (query: string) => void) {
    function draw() {
      feedback.textContent = ''
      list.replaceChildren(options(tagName(search.value)))
      list.querySelectorAll<HTMLButtonElement>('[role="option"]').forEach((row, i) => {
        row.id = `tagPickerOption-${i}`
        row.tabIndex = -1
      })
      list.scrollTop = 0
      updateRows()
    }
    search.oninput = draw
    search.onkeydown = e => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (!rows.length) return
        const step = e.key === 'ArrowDown' ? 1 : -1
        setActive(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        const query = tagName(search.value)
        if (active >= 0) rows[active].click()
        else if (query) submit(query)
      }
    }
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
  return { popup, list, feedback, search, updateRows, open, close }
}

export function pickParent(at: HTMLButtonElement, roots: Tag[], select: (tag?: Tag) => void) {
  const menu = pickerMenu(at, tr('选择父标签', 'Choose parent tag'), tr('搜索父标签…', 'Search parent tags…'))
  menu.popup.classList.add('parent-picker')
  // On phones leave room for the choices until the user taps Search.
  menu.popup.autofocus = matchMedia('(pointer: coarse)').matches
  function choose(tag?: Tag) {
    select(tag)
    menu.close()
  }
  function choices(query: string) {
    const content = document.createDocumentFragment()
    function add(tag?: Tag) {
      const row = button('parent-option', '', () => choose(tag))
      row.value = tag?.id ?? ''
      row.title = tag?.name ?? tr('无父标签', 'No parent')
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(row.value === at.value))
      const dot = el('span', 'tag-dot')
      paintTag(dot, tag?.color ?? 'default')
      row.append(dot, el('span', 'tag-name', row.title))
      if (row.value === at.value) row.append(icon('check', 17))
      content.append(row)
    }
    const key = nameKey(query)
    if (!key) add()
    for (const tag of roots) if (nameKey(tag.name).includes(key)) add(tag)
    if (!content.childElementCount) content.append(el('p', 'tag-picker-empty', tr('没有匹配的父标签', 'No matching parent tags')))
    return content
  }
  return menu.open(choices, query => {
    const exact = roots.find(tag => nameKey(tag.name) === nameKey(query))
    if (exact) choose(exact)
    else if (menu.list.childElementCount === 1) menu.list.querySelector('button')?.click()
  })
}

/** Each choice is applied immediately; creating a tag is one confirmed catalog write. */
export function tagPicker({ at, catalog, selected, save, onSelect }: TagPickerOptions) {
  const menu = pickerMenu(at, tr('添加标签', 'Add tags'), tr('搜索或添加标签…', 'Search or add a tag…'))
  const { popup, list, feedback, search } = menu
  list.setAttribute('aria-multiselectable', 'true')
  const collapsed = new Set<string>()
  const exact = (text: string) => catalog.items.find(t => nameKey(t.name) === nameKey(text))
  function toggle(tag: Tag) {
    if (popup.inert) return
    onSelect(selected.includes(tag.id) ? selected.filter(id => id !== tag.id) : [...selected, tag.id])
    menu.close()
  }
  function option(tag: Tag) {
    const row = button('tag-pill tag-picker-option', '', () => toggle(tag))
    row.dataset.tag = tag.id
    row.setAttribute('role', 'option')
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
    return row
  }
  function choices(query: string) {
    const content = document.createDocumentFragment()
    const { independent, families } = noteTagSections(catalog.items, query)
    content.append(...independent.map(option))
    for (const { tag, children } of families) {
      const root = option(tag)
      const group = el('div', 'tag-picker-group')
      paintTag(group, tag.color)
      group.setAttribute('role', 'group')
      group.setAttribute('aria-label', tag.name)
      const sub = el('div', 'tag-picker-children')
      sub.append(...children.map(option))
      const { expand, panel } = tagDisclosure(tag, sub, query ? new Set() : collapsed, () => {
        menu.updateRows()
        search.focus({ preventScroll: true })
      })
      group.append(expand, root, panel)
      content.append(group)
    }
    if (query && !exact(query)) {
      const create = button('tag-pill tag-picker-option tag-picker-create', '', () => void createTag(query))
      create.setAttribute('role', 'option')
      create.setAttribute('aria-selected', 'false')
      create.append(icon('plus', 14), el('span', 'tag-name', tr(`创建 “${query}”`, `Create “${query}”`)))
      content.append(create)
    }
    if (!content.childElementCount) content.append(el('p', 'tag-picker-empty', tr('还没有标签，输入名称即可创建。', 'No tags yet. Type a name to create one.')))
    return content
  }
  async function createTag(text: string) {
    if (popup.inert) return
    const same = exact(text)
    if (same) { toggle(same); return }
    const tag: Tag = { id: nt.id(), name: text, color: 'default' }
    const next = { ...catalog, items: [...catalog.items, tag] }
    feedback.textContent = ''
    popup.setAttribute('aria-busy', 'true')
    popup.inert = true
    try {
      await save(catalog, next)
    } catch (e) {
      feedback.textContent = e instanceof Error && e.message === 'tag_conflict'
        ? tr('标签已在别处更新，请关闭后重新打开。', 'Tags changed elsewhere. Close and reopen to refresh.')
        : tr('未能保存标签，请检查存储空间后重试。', 'Could not save the tag. Check storage and retry.')
      return
    } finally {
      popup.inert = false
      popup.removeAttribute('aria-busy')
      if (feedback.textContent) search.focus({ preventScroll: true })
    }
    toggle(tag)
  }
  return menu.open(choices, createTag)
}
