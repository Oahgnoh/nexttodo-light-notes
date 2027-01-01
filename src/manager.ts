import { colors, deleteTags, nameKey, nameLimit, sameCatalog, type Catalog, type Tag } from './tags'
import type { Notebook } from './notes'
import { colorLabel, tagDot } from './tag-ui'
import './manager.css'

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const setText = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }

export type TagManagerOptions = {
  onBack: () => void
}

/** The tag page lives inside Light Notes so forward and back use the note transitions. */
export function createTagManager(book: Notebook, { onBack }: TagManagerOptions) {
  const root = byId('tagsPage')
  const backButton = byId<HTMLButtonElement>('tagsBack')
  const title = byId('tagTitle')
  const compose = byId('createTagForm')
  const newName = byId<HTMLInputElement>('newTagName')
  const submit = byId<HTMLButtonElement>('createTag')
  const list = byId('tagList')
  const notice = byId('tagError')
  const summary = byId('tagSummary')

  let catalog: Catalog = book.catalog
  let editingId: string | undefined
  let saving = false
  let confirming = false
  let writeDone: Promise<void> = Promise.resolve()
  const blurTimers = new WeakMap<HTMLInputElement, number>()

  function cancelBlur(input: HTMLInputElement) {
    const timer = blurTimers.get(input)
    if (timer !== undefined) window.clearTimeout(timer)
    blurTimers.delete(input)
  }

  function clearError() {
    notice.textContent = ''
    notice.hidden = true
  }
  function showError(text: string) {
    notice.textContent = text
    notice.hidden = false
  }
  function updateCompose() {
    submit.disabled = saving || !newName.value.trim()
  }
  function current(id: string) {
    return catalog.items.find(tag => tag.id === id)
  }
  function problemWith(name: string, except?: string) {
    if (!name) return tr('标签名称不能为空。', 'A tag name is required.')
    if (catalog.items.some(tag => tag.id !== except && nameKey(tag.name) === nameKey(name))) {
      return tr('已有同名标签。', 'A tag with that name already exists.')
    }
    return ''
  }
  function updateChrome() {
    setText(title, tr('标签管理', 'Manage tags'))
    const backLabel = tr('返回笔记', 'Back to notes')
    backButton.setAttribute('aria-label', backLabel)
    backButton.title = backLabel
    compose.hidden = false
    const count = catalog.items.length
    setText(summary, count ? tr(`${count} 个标签`, `${count} tag${count === 1 ? '' : 's'}`) : '')
  }

  function translate() {
    newName.placeholder = tr('输入标签名称…', 'Tag name…')
    newName.setAttribute('aria-label', tr('新标签名称', 'New tag name'))
    setText(submit, tr('添加', 'Add'))
    list.setAttribute('aria-label', tr('标签列表', 'Tags'))
    draw()
  }

  function write(next: Catalog) {
    if (saving) return Promise.resolve(false)
    saving = true
    root.setAttribute('aria-busy', 'true')
    updateCompose()
    const work = (async () => {
      try {
        await book.updateCatalog(catalog, next)
        catalog = next
        clearError()
        return true
      } catch (e) {
        if (e instanceof Error && e.message === 'tag_conflict') {
          catalog = book.catalog
          editingId = undefined
          draw()
          showError(tr('标签已在别处更新，已载入最新内容。', 'Tags changed elsewhere. The latest version is shown now.'))
        } else {
          showError(tr('未能保存修改，请检查存储空间后重试。', 'Could not save the change. Check storage and try again.'))
        }
        return false
      } finally {
        saving = false
        root.removeAttribute('aria-busy')
        updateCompose()
      }
    })()
    writeDone = work.then(() => {})
    return work
  }

  async function saveName(id: string, input: HTMLInputElement) {
    if (saving) return false
    const tag = current(id)
    if (!tag) return false
    const text = input.value.trim()
    if (text === tag.name) { input.value = tag.name; return true }
    const problem = problemWith(text, id)
    if (problem) { showError(problem); input.focus({ preventScroll: true }); return false }
    const next = { ...catalog, items: catalog.items.map(t => t.id === id ? { ...t, name: text } : t) }
    const ok = await write(next)
    if (ok) input.value = text
    return ok
  }

  function updateEditorColor(color: Tag['color']) {
    const item = list.querySelector<HTMLElement>('.tags-item-editing')
    if (!item) return
    ;(item.querySelector('.tags-edit-name > .tag-hue') as HTMLElement).dataset.color = color
    for (const swatch of item.querySelectorAll<HTMLElement>('.tags-swatch')) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color))
    }
  }

  async function recolor(id: string, color: Tag['color']) {
    if (saving) return
    const tag = current(id)
    if (!tag) return
    const input = list.querySelector<HTMLInputElement>('.tags-name-input')
    if (input && input.value.trim() !== tag.name && !await saveName(id, input)) return
    const latest = current(id)
    if (!latest) return
    if (latest.color === color) { updateEditorColor(color); return }
    const next = { ...catalog, items: catalog.items.map(t => t.id === id ? { ...t, color } : t) }
    if (await write(next)) updateEditorColor(color)
  }

  function icon(name: string, size: number) {
    const node = document.createElement('nt-icon')
    node.setAttribute('name', name)
    node.setAttribute('size', String(size))
    node.setAttribute('aria-hidden', 'true')
    return node
  }

  function closeEditor(focusRow = true) {
    const id = editingId
    editingId = undefined
    clearError()
    draw()
    if (id && focusRow) {
      list.querySelector<HTMLElement>(`.tags-item[data-tag="${CSS.escape(id)}"] .tags-row`)?.focus({ preventScroll: true })
    }
  }

  async function finishEditing(id: string, input: HTMLInputElement, focusRow = true) {
    cancelBlur(input)
    if (!await saveName(id, input)) return false
    if (!current(id)) return false
    if (editingId === id) closeEditor(focusRow)
    return true
  }

  function renderEditor(tag: Tag, item: HTMLElement, draft: string) {
    const editor = document.createElement('div')
    editor.className = 'tags-editor'
    editor.id = 'tagEditor'

    const field = document.createElement('div')
    field.className = 'tags-edit-name'
    const input = document.createElement('input')
    input.className = 'tags-name-input'
    input.type = 'text'
    input.value = draft
    input.maxLength = nameLimit
    input.placeholder = tr('标签名称', 'Tag name')
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('aria-label', tr('标签名称', 'Tag name'))
    input.addEventListener('input', () => { cancelBlur(input); clearError() })
    input.addEventListener('keydown', e => {
      if (e.isComposing) return
      if (e.key === 'Enter') {
        e.preventDefault()
        cancelBlur(input)
        void finishEditing(tag.id, input)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!saving && !confirming) closeEditor()
      }
    })
    input.addEventListener('blur', e => {
      const next = e.relatedTarget
      if (confirming || (next instanceof Node && item.contains(next))) return
      blurTimers.set(input, window.setTimeout(() => {
        blurTimers.delete(input)
        if (!input.isConnected || confirming || saving || editingId !== tag.id) return
        void finishEditing(tag.id, input, false)
      }, 0))
    })
    const save = document.createElement('button')
    save.type = 'button'
    save.className = 'tags-save-name'
    const saveLabel = tr('保存名称', 'Save name')
    save.title = saveLabel
    save.setAttribute('aria-label', saveLabel)
    save.append(icon('check', 17))
    save.onclick = () => void finishEditing(tag.id, input)
    field.append(tagDot(tag), input, save)

    const options = document.createElement('div')
    options.className = 'tags-edit-options'
    const palette = document.createElement('div')
    palette.className = 'tags-colors'
    palette.setAttribute('role', 'group')
    palette.setAttribute('aria-label', tr('标签颜色', 'Tag color'))
    for (const color of colors) {
      const swatch = document.createElement('button')
      swatch.type = 'button'
      swatch.className = 'tags-swatch'
      swatch.dataset.color = color
      swatch.setAttribute('aria-label', colorLabel(color))
      swatch.title = colorLabel(color)
      swatch.setAttribute('aria-pressed', String(tag.color === color))
      swatch.append(tagDot({ ...tag, color }))
      swatch.onclick = () => void recolor(tag.id, color)
      palette.append(swatch)
    }
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'tags-delete'
    const removeLabel = tr('删除标签', 'Delete tag')
    remove.title = removeLabel
    remove.setAttribute('aria-label', removeLabel)
    remove.append(icon('trash-2', 17))
    remove.onclick = async () => {
      if (saving || confirming) return
      const latest = current(tag.id)
      if (!latest) return
      const prompt = tr(`删除标签「${latest.name}」？它会从所有关联笔记中移除，不会删除笔记内容。`,
        `Delete the tag “${latest.name}”? It will be removed from all tagged notes; your notes will not be deleted.`)
      confirming = true
      let ok = false
      try { ok = await nt.ui.confirm(prompt) }
      finally { confirming = false }
      if (!ok || !current(tag.id) || saving) {
        if (editingId === tag.id) input.focus({ preventScroll: true })
        return
      }
      if (await write(deleteTags(catalog, new Set([tag.id])))) {
        editingId = undefined
        clearError()
        draw()
      }
    }
    options.append(palette, remove)
    editor.append(field, options)
    item.append(editor)
    queueMicrotask(() => {
      if (editingId !== tag.id || !input.isConnected) return
      input.focus({ preventScroll: true })
      input.setSelectionRange?.(-1, -1)
    })
  }

  function renderList(draft?: string) {
    list.replaceChildren()
    if (!catalog.items.length) {
      const empty = document.createElement('div')
      empty.className = 'tags-empty'
      const mark = icon('tag', 26)
      const heading = document.createElement('p')
      heading.textContent = tr('还没有标签', 'No tags yet')
      const hint = document.createElement('span')
      hint.textContent = tr('在上方输入名称，按回车即可添加。', 'Type a name above and press Enter to add one.')
      empty.append(mark, heading, hint)
      list.append(empty)
      return
    }
    for (const tag of catalog.items) {
      const item = document.createElement('div')
      item.className = editingId === tag.id ? 'tags-item tags-item-editing' : 'tags-item'
      item.dataset.tag = tag.id
      if (editingId === tag.id) {
        renderEditor(tag, item, draft ?? tag.name)
      } else {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'tags-row'
        row.title = tr(`编辑标签「${tag.name}」`, `Edit tag “${tag.name}”`)
        row.setAttribute('aria-expanded', 'false')
        row.setAttribute('aria-controls', 'tagEditor')
        const name = document.createElement('span')
        name.className = 'tag-name'
        name.textContent = tag.name
        row.append(tagDot(tag), name, icon('pencil', 16))
        row.onclick = () => void openEditor(tag.id)
        item.append(row)
      }
      list.append(item)
    }
  }

  async function openEditor(id: string) {
    if (saving || confirming || !current(id)) return
    const previous = editingId
    if (previous && previous !== id) {
      const input = list.querySelector<HTMLInputElement>('.tags-name-input')
      if (input && !await saveName(previous, input)) return
      if (!current(id)) return
    }
    editingId = id
    clearError()
    draw()
  }

  function draw(draft?: string) {
    updateChrome()
    if (editingId && !current(editingId)) editingId = undefined
    renderList(draft)
  }

  function open() {
    catalog = book.catalog
    editingId = undefined
    clearError()
    newName.value = ''
    updateCompose()
    draw()
  }

  function sync(next: Catalog) {
    if (sameCatalog(catalog, next)) {
      if (!editingId) renderList()
      return
    }
    catalog = next
    const draft = list.querySelector<HTMLInputElement>('.tags-name-input')?.value
    if (editingId && !current(editingId)) editingId = undefined
    draw(draft)
  }

  /** Returns true when an open editor consumed Back and the manager stays visible. */
  async function back() {
    if (!editingId) return false
    if (saving) await writeDone
    if (!editingId) return true
    const input = list.querySelector<HTMLInputElement>('.tags-name-input')
    if (input) await finishEditing(editingId, input, false)
    return true
  }

  async function close() {
    if (saving) await writeDone
    if (editingId) {
      const input = list.querySelector<HTMLInputElement>('.tags-name-input')
      if (input && !await saveName(editingId, input) && editingId) return false
      editingId = undefined
      clearError()
    }
    return true
  }

  async function goBack() {
    if (!await back()) onBack()
  }
  backButton.onclick = () => void goBack()
  newName.addEventListener('input', () => { clearError(); updateCompose() })
  async function addTag() {
    if (saving) return
    if (editingId) {
      const input = list.querySelector<HTMLInputElement>('.tags-name-input')
      if (input && !await saveName(editingId, input)) return
      editingId = undefined
      clearError()
      draw()
    }
    const text = newName.value.trim()
    const problem = problemWith(text)
    if (problem) { showError(problem); newName.focus(); return }
    const tag: Tag = { id: nt.id(), name: text, color: colors[catalog.items.length % colors.length] }
    const ok = await write({ ...catalog, items: [...catalog.items, tag] })
    if (!ok) return
    newName.value = ''
    updateCompose()
    draw()
    list.querySelector<HTMLElement>(`.tags-item[data-tag="${CSS.escape(tag.id)}"]`)?.scrollIntoView({ block: 'nearest' })
    newName.focus({ preventScroll: true })
  }
  newName.addEventListener('keydown', e => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); void addTag() }
  })
  submit.onclick = () => void addTag()

  return { open, sync, translate, back, close }
}
