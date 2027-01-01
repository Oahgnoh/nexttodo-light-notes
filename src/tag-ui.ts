import { colors, deleteTags, nameKey, nameLimit, type Catalog, type Color, type Tag } from './tags'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const colorNames = ['蓝色', '青色', '绿色', '橙色', '红色', '紫色', '粉色', '灰色']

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

export function tagDot(tag: Tag) {
  const dot = el('span', 'tag-dot')
  dot.dataset.color = tag.color
  return dot
}

export function tagPill(tag: Tag, action: () => void, remove = false) {
  const b = button('tag-pill', '', action)
  b.dataset.color = tag.color
  b.dataset.tag = tag.id
  b.title = remove ? tr(`移除标签「${tag.name}」`, `Remove tag “${tag.name}”`) : tr(`查看「${tag.name}」笔记`, `Show notes tagged “${tag.name}”`)
  b.setAttribute('aria-label', b.title)
  b.append(tagDot(tag), el('span', 'tag-name', tag.name))
  if (remove) b.append(el('span', 'tag-cross', '×'))
  return b
}

export function renderTags(container: HTMLElement, tags: Tag[], click: (id: string) => void, add?: () => void) {
  const pills = tags.map(t => tagPill(t, () => click(t.id), !!add))
  if (add) {
    const label = tr('添加标签', 'Add tags')
    const b = button('tag-add', tags.length ? '＋' : `＋ ${label}`, add)
    b.setAttribute('aria-label', label)
    pills.push(b)
  }
  container.hidden = !pills.length
  container.replaceChildren(...pills)
}

type Options = {
  catalog: Catalog
  counts?: Map<string, number>
  selected?: string[] // Present only in the note picker, not in the manager.
  save: (expected: Catalog, next: Catalog) => Promise<void>
}

/** The picker stages new tags and associations until Done. In the manager each
 * confirmed edit is one independent catalog write, never a batch of note edits. */
export async function tagDialog(options: Options) {
  const picker = options.selected !== undefined
  let catalog = options.catalog
  const selected = new Set(options.selected)
  let batch = false, editing = false, saving = false
  let query = ''
  let result: { ids?: string[]; filter?: string } | undefined
  const popup = el('dialog', 'tag-sheet')
  popup.setAttribute('aria-labelledby', 'tagTitle')
  const head = el('div', 'tag-head')
  const content = el('div', 'tag-content')
  const feedback = el('p', 'tag-feedback')
  feedback.setAttribute('role', 'alert')
  const foot = el('div', 'tag-foot')
  popup.append(head, content, feedback, foot)
  const done = tr('完成', 'Done'), cancel = tr('取消', 'Cancel')
  const creation = tr('新建标签', 'New tag')
  const close = () => { if (!saving) popup.close() }

  function back() {
    if (saving) return
    if (editing) return showList()
    if (batch) {
      batch = false
      selected.clear()
      return showList()
    }
    close()
  }

  function header(text: string, right?: HTMLButtonElement) {
    const title = el('h2', '', text)
    title.id = 'tagTitle'
    const dismiss = editing || picker || batch ? cancel : tr('返回', 'Back')
    head.replaceChildren(button('tag-link', dismiss, back), title, right ?? el('span', ''))
    content.replaceChildren()
    feedback.textContent = ''
    foot.replaceChildren()
  }

  async function commit(next: Catalog, success: () => void) {
    if (saving) return
    saving = true
    popup.setAttribute('aria-busy', 'true')
    popup.inert = true
    try {
      await options.save(picker ? options.catalog : catalog, next)
      catalog = next
    } catch (e) {
      feedback.textContent = e instanceof Error && e.message === 'tag_conflict'
        ? tr('标签已在别处更新，请关闭后重新打开。', 'Tags changed elsewhere. Close and reopen to refresh.')
        : tr('未能保存标签，请检查存储空间后重试。', 'Could not save tags. Check storage and retry.')
      return
    } finally {
      popup.inert = false
      popup.removeAttribute('aria-busy')
      saving = false
    }
    success()
  }

  async function remove(ids: Set<string>) {
    if (saving) return
    const count = ids.size
    const text = tr(`删除 ${count} 个标签？这些标签将从所有关联笔记中移除，不会删除笔记内容。`,
      `Delete ${count} tag${count === 1 ? '' : 's'} from all notes? Your notes will not be deleted.`)
    if (!await nt.ui.confirm(text) || !popup.open) return
    await commit(deleteTags(catalog, ids), () => {
      selected.clear()
      batch = false
      showList()
    })
  }

  function edit(tag?: Tag) {
    editing = true
    let color: Color = tag?.color ?? (batch ? catalog.items.find(t => selected.has(t.id))!.color : colors[catalog.items.length % colors.length])
    const save = button('tag-link strong', tr('保存', 'Save'), submit)
    header(batch ? tr('修改颜色', 'Change color') : tag ? tr('编辑标签', 'Edit tag') : creation, save)
    const panel = el('div', 'tag-form')
    const name = el('input', 'tag-input')
    name.placeholder = tr('标签名称', 'Tag name')
    name.setAttribute('aria-label', name.placeholder)
    name.autocomplete = 'off'
    name.maxLength = nameLimit
    name.value = tag?.name ?? query.trim().slice(0, nameLimit)
    name.oninput = () => { feedback.textContent = ''; save.disabled = !name.value.trim() }
    name.onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit() }
    }
    if (!batch) {
      save.disabled = !name.value.trim()
      panel.append(name)
    }
    const palette = el('div', 'tag-palette')
    for (const [i, c] of colors.entries()) {
      const b = button('tag-swatch', '', () => {
        color = c
        for (const item of palette.children) item.setAttribute('aria-pressed', String(item === b))
      })
      b.dataset.color = c
      b.title = tr(colorNames[i], c)
      b.setAttribute('aria-label', b.title)
      b.setAttribute('aria-pressed', String(c === color))
      palette.append(b)
    }
    panel.append(el('div', 'tag-caption', tr('标签颜色', 'Tag color')), palette)
    if (tag) {
      const view = button('tag-option', tr('查看关联笔记', 'View tagged notes'), () => { result = { filter: tag.id }; close() })
      view.append(el('span', 'tag-number', String(options.counts?.get(tag.id) ?? 0)))
      panel.append(view)
      foot.append(button('tag-danger', tr('删除标签', 'Delete tag'), () => void remove(new Set([tag.id]))))
    }
    content.append(panel)
    if (!batch) { name.focus(); name.select() }
    else save.focus()

    function submit() {
      const text = name.value.trim()
      if (!batch && !text) return
      if (!batch && catalog.items.some(t => t.id !== tag?.id && nameKey(t.name) === nameKey(text))) {
        feedback.textContent = tr('已有同名标签，请换个名称。', 'That tag already exists. Choose another name.')
        name.focus()
        return
      }
      const items = catalog.items.map(t => {
        if (batch && selected.has(t.id)) return { ...t, color }
        return t.id === tag?.id ? { ...t, name: text, color } : t
      })
      if (!tag && !batch) items.push({ id: nt.id(), name: text, color })
      const next = { ...catalog, items }
      if (picker) {
        selected.add(items.at(-1)!.id)
        catalog = next
        query = ''
        showList()
      } else void commit(next, () => {
        batch = false
        query = ''
        selected.clear()
        showList()
      })
    }
  }

  function showList() {
    editing = false
    const toggle = button('tag-link strong', picker ? done : tr('选择', 'Select'), () => {
      if (picker) {
        void commitPicker()
      } else if (batch) {
        const all = filtered().every(t => selected.has(t.id))
        for (const t of filtered()) all ? selected.delete(t.id) : selected.add(t.id)
        draw()
      } else { batch = true; showList() }
    })
    const title = picker ? tr('选择标签', 'Choose tags') : tr('标签管理', 'Manage tags')
    header(title, toggle)
    const search = el('input', 'tag-input')
    search.type = 'search'
    search.placeholder = tr('搜索标签', 'Search tags')
    search.setAttribute('aria-label', search.placeholder)
    search.autocomplete = 'off'
    search.maxLength = nameLimit
    search.value = query
    const chosen = el('div', 'tag-chosen')
    const list = el('div', 'tag-options')
    const create = button('tag-new', '', () => edit())
    const count = (t: Tag) => options.counts?.get(t.id) ?? 0
    const tags = catalog.items.slice().sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name))
    const filtered = () => tags.filter(t => nameKey(t.name).includes(nameKey(query)))
    content.append(search, chosen, create, list)
    const recolor = button('tag-link', tr('修改颜色', 'Change color'), () => edit())
    const del = button('tag-danger', tr('删除标签', 'Delete tags'), () => void remove(new Set(selected)))
    if (batch) foot.append(recolor, del)
    search.oninput = () => { query = search.value; list.scrollTop = 0; draw() }
    search.onkeydown = e => {
      if (e.key !== 'Enter' || e.isComposing || batch) return
      e.preventDefault()
      const match = tags.find(t => nameKey(t.name) === nameKey(query))
      if (match) choose(match)
      else if (query.trim()) edit()
    }
    function choose(tag: Tag) {
      if (!picker && !batch) return edit(tag)
      if (selected.has(tag.id)) selected.delete(tag.id)
      else selected.add(tag.id)
      draw()
    }
    function draw() {
      const visible = filtered()
      if (batch) {
        head.querySelector('h2')!.textContent = tr(`已选 ${selected.size} 项`, `${selected.size} selected`)
        toggle.textContent = visible.length && visible.every(t => selected.has(t.id)) ? tr('取消全选', 'Clear all') : tr('全选', 'Select all')
        del.disabled = recolor.disabled = !selected.size
      }
      toggle.disabled = !picker && !(batch ? visible : tags).length
      create.hidden = batch || tags.some(t => nameKey(t.name) === nameKey(query))
      create.textContent = query.trim() ? tr(`＋ 新建「${query.trim()}」`, `＋ Create “${query.trim()}”`) : `＋ ${creation}`
      if (picker) chosen.replaceChildren(...tags.filter(t => selected.has(t.id)).map(t => tagPill(t, () => choose(t), true)))
      const active = document.activeElement
      const focused = active instanceof HTMLElement && list.contains(active) ? active.dataset.tag : undefined
      const top = list.scrollTop
      const rows = visible.map(t => {
        const b = button('tag-option', '', () => choose(t))
        b.dataset.tag = t.id
        b.append(tagDot(t), el('span', 'tag-option-name', t.name))
        if (options.counts) b.append(el('span', 'tag-number', String(count(t))))
        if (picker || batch) b.setAttribute('aria-pressed', String(selected.has(t.id)))
        b.append(el('span', 'tag-check', picker || batch ? (selected.has(t.id) ? '✓' : '') : '›'))
        return b
      })
      list.replaceChildren(...rows)
      if (!visible.length) list.append(el('p', 'tag-empty', query.trim() ? tr('没有匹配的标签', 'No matching tags') : tr('还没有标签', 'No tags yet')))
      list.scrollTop = top
      if (focused) rows.find(r => r.dataset.tag === focused)?.focus({ preventScroll: true })
    }
    draw()
    if (popup.open) toggle.focus({ preventScroll: true })
  }

  function commitPicker() {
    // Newly created tags removed again before Done were never committed.
    const original = new Set(options.catalog.items.map(t => t.id))
    const pending = { ...catalog, items: catalog.items.filter(t => original.has(t.id) || selected.has(t.id)) }
    return commit(pending, () => { result = { ids: [...selected] }; close() })
  }

  let off: (() => void) | undefined
  function onBack() {
    back()
    if (popup.open) off = nt.ui.onBack(onBack)
  }
  popup.oncancel = e => { e.preventDefault(); back() }
  popup.onclick = e => {
    if (e.target !== popup) return
    const r = popup.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) back()
  }
  showList()
  document.body.append(popup)
  try {
    popup.showModal()
    off = nt.ui.onBack?.(onBack)
    await new Promise<void>(resolve => { popup.onclose = () => resolve() })
    return result
  } finally {
    off?.()
    popup.remove()
  }
}
