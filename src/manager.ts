import { emptyCatalog, readCatalog, saveCatalog, deleteTags, tagIndex, colors, nameKey, nameLimit, type Catalog, type Tag, type Tagged } from './tags'
import { colorLabel, tagDot } from './tag-ui'
import { confirmDialog } from './confirm'
import './manager.css'

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const root = byId('tagsPage')
const back = byId<HTMLButtonElement>('tagsBack')
const newName = byId<HTMLInputElement>('newTagName')
const submit = byId<HTMLButtonElement>('createTag')
const list = byId('tagList')
const notice = byId('tagError')
const loading = byId('tagLoading')
const summary = byId('tagSummary')
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const setText = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }

let catalog: Catalog = emptyCatalog()
let counts = new Map<string, number>()
let editingId: string | undefined
let saving = false
let external = false
let refreshTimer: number | undefined
let loadingRevision = 0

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

function translate() {
  document.documentElement.lang = nt.context.language
  document.title = tr('标签管理', 'Manage tags')
  back.setAttribute('aria-label', tr('返回轻记', 'Back to Light Notes'))
  back.title = tr('返回轻记', 'Back to Light Notes')
  setText(byId('tagsBackLabel'), tr('轻记', 'Notes'))
  newName.placeholder = tr('输入标签名称…', 'Tag name…')
  newName.setAttribute('aria-label', tr('新标签名称', 'New tag name'))
  setText(submit, tr('添加', 'Add'))
  list.setAttribute('aria-label', tr('标签列表', 'Tags'))
  updateSummary()
  renderList()
}

function updateSummary() {
  setText(summary, catalog.items.length ? tr(`${catalog.items.length} 个标签`, `${catalog.items.length} tag${catalog.items.length === 1 ? '' : 's'}`) : '')
}

function updateRowName(id: string, name: string) {
  const item = list.querySelector<HTMLElement>(`.tags-item[data-tag="${CSS.escape(id)}"]`)
  if (item) setText(item.querySelector<HTMLElement>('.tags-row .tag-name')!, name)
}

function updateColor(id: string, color: Tag['color']) {
  const item = list.querySelector<HTMLElement>(`.tags-item[data-tag="${CSS.escape(id)}"]`)
  if (!item) return
  (item.querySelector('.tags-row .tag-hue') as HTMLElement).dataset.color = color
  for (const swatch of item.querySelectorAll<HTMLElement>('.tags-swatch')) {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color))
  }
}

async function write(next: Catalog) {
  if (saving) return false
  saving = true
  root.setAttribute('aria-busy', 'true')
  updateCompose()
  try {
    await saveCatalog(nt.storage, catalog, next)
    catalog = next
    clearError()
    return true
  } catch (e) {
    if (e instanceof Error && e.message === 'tag_conflict') {
      showError(tr('标签已在别处更新，已载入最新内容。', 'Tags changed elsewhere. The latest version is shown now.'))
      await load()
    } else {
      showError(tr('未能保存修改，请检查存储空间后重试。', 'Could not save the change. Check storage and try again.'))
    }
    return false
  } finally {
    saving = false
    root.removeAttribute('aria-busy')
    updateCompose()
  }
}

async function commitName(id: string, input: HTMLInputElement) {
  if (saving) return false
  const tag = current(id)
  if (!tag) return false
  const original = input.dataset.original ?? tag.name
  const text = input.value.trim()
  if (text === original) { input.value = original; return true }
  if (!text) { input.value = original; return true }
  const problem = problemWith(text, id)
  if (problem) { showError(problem); return false }
  const next = { ...catalog, items: catalog.items.map(t => t.id === id ? { ...t, name: text } : t) }
  const ok = await write(next)
  if (ok) {
    input.dataset.original = text
    input.value = text
    updateRowName(id, text)
  }
  return ok
}

async function recolor(id: string, color: Tag['color']) {
  if (saving) return
  const item = list.querySelector<HTMLElement>(`.tags-item[data-tag="${CSS.escape(id)}"]`)
  const input = item?.querySelector<HTMLInputElement>('.tags-name-input')
  if (input && input.value.trim() !== (input.dataset.original ?? '')) {
    if (!await commitName(id, input)) return
  }
  const tag = current(id)
  if (!tag || tag.color === color) return
  const next = { ...catalog, items: catalog.items.map(t => t.id === id ? { ...t, color } : t) }
  if (await write(next)) updateColor(id, color)
}

function renderList() {
  list.replaceChildren()
  updateSummary()
  if (!catalog.items.length) {
    const empty = document.createElement('div')
    empty.className = 'tags-empty'
    const icon = document.createElement('nt-icon')
    icon.setAttribute('name', 'tag')
    icon.setAttribute('size', '26')
    icon.setAttribute('aria-hidden', 'true')
    const heading = document.createElement('p')
    heading.textContent = tr('还没有标签', 'No tags yet')
    const hint = document.createElement('span')
    hint.textContent = tr('在上方输入名称，按回车即可添加。', 'Type a name above and press Enter to add one.')
    empty.append(icon, heading, hint)
    list.append(empty)
    return
  }
  catalog.items.forEach((tag, index) => {
    const item = document.createElement('div')
    item.className = 'tags-item'
    item.dataset.tag = tag.id
    const open = editingId === tag.id
    if (open) item.dataset.open = ''

    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'tags-row'
    row.setAttribute('aria-expanded', String(open))
    row.setAttribute('aria-controls', `tagEditor-${index}`)
    row.append(tagDot(tag))
    const name = document.createElement('span')
    name.className = 'tag-name'
    name.textContent = tag.name
    name.title = tag.name
    const count = counts.get(tag.id) ?? 0
    const number = document.createElement('span')
    number.className = 'tags-count'
    number.textContent = tr(`${count} 篇笔记`, `${count} note${count === 1 ? '' : 's'}`)
    const chevron = document.createElement('nt-icon')
    chevron.setAttribute('name', 'chevron-down')
    chevron.setAttribute('size', '18')
    chevron.setAttribute('aria-hidden', 'true')
    row.append(name, number, chevron)
    row.onclick = () => {
      if (saving) return
      editingId = editingId === tag.id ? undefined : tag.id
      clearError()
      renderList()
      if (editingId) list.querySelector<HTMLInputElement>(`.tags-item[data-tag="${CSS.escape(tag.id)}"] .tags-name-input`)?.focus()
      if (!editingId && external) { external = false; void load() }
    }
    item.append(row)

    const editor = document.createElement('div')
    editor.className = 'tags-editor'
    editor.id = `tagEditor-${index}`
    editor.hidden = !open
    const input = document.createElement('input')
    input.className = 'tags-name-input'
    input.type = 'text'
    input.value = tag.name
    input.dataset.original = tag.name
    input.maxLength = nameLimit
    input.autocomplete = 'off'
    input.spellcheck = false
    input.setAttribute('aria-label', tr('标签名称', 'Tag name'))
    input.addEventListener('input', () => clearError())
    input.addEventListener('blur', e => {
      if (e.relatedTarget instanceof Node && editor.contains(e.relatedTarget)) return
      void commitName(tag.id, input)
    })
    input.addEventListener('keydown', e => {
      if (e.isComposing) return
      if (e.key === 'Enter') {
        e.preventDefault()
        void commitName(tag.id, input)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        input.value = input.dataset.original ?? tag.name
        clearError()
        input.blur()
      }
    })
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
    const actions = document.createElement('div')
    actions.className = 'tags-actions'
    const view = document.createElement('button')
    view.type = 'button'
    view.className = 'tags-view'
    view.disabled = count === 0
    view.textContent = tr('查看关联笔记', 'View tagged notes')
    view.onclick = async () => {
      if (saving) return
      if (input.value.trim() !== (input.dataset.original ?? '')) {
        if (!await commitName(tag.id, input)) return
      }
      if (!current(tag.id)) return
      clearError()
      try { await nt.ui.go('page', { id: 'notes', item: 'tag:' + tag.id }) }
      catch { showError(tr('无法打开轻记，请重试。', 'Could not open Light Notes. Try again.')) }
    }
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'tags-delete'
    const trash = document.createElement('nt-icon')
    trash.setAttribute('name', 'trash-2')
    trash.setAttribute('size', '16')
    trash.setAttribute('aria-hidden', 'true')
    remove.append(trash, document.createTextNode(tr('删除标签', 'Delete tag')))
    remove.onclick = async () => {
      if (saving) return
      const latest = current(tag.id)
      if (!latest) return
      const prompt = tr(`删除标签「${latest.name}」？它会从所有关联笔记中移除，不会删除笔记内容。`,
        `Delete the tag “${latest.name}”? It will be removed from all tagged notes; your notes will not be deleted.`)
      if (!await confirmDialog(prompt)) return
      const target = current(tag.id)
      if (!target || saving) return
      if (await write(deleteTags(catalog, new Set([tag.id])))) {
        if (editingId === tag.id) editingId = undefined
        renderList()
      }
    }
    actions.append(view, remove)
    editor.append(input, palette, actions)
    item.append(editor)
    list.append(item)
  })
}

async function load() {
  const revision = ++loadingRevision
  try {
    const [next, keys] = await Promise.all([readCatalog(nt.storage), nt.storage.keys()])
    const tagged: Tagged[] = []
    const noteKeys = keys.filter(key => key.startsWith('note:'))
    for (let i = 0; i < noteKeys.length; i += 32) {
      await Promise.all(noteKeys.slice(i, i + 32).map(async key => {
        const value = await nt.storage.get(key) as Tagged | undefined
        if (value && Array.isArray(value.tagIds)) tagged.push(value)
      }))
    }
    if (revision !== loadingRevision) return
    catalog = next
    counts = tagIndex(catalog.items, tagged).counts
    if (editingId && !catalog.items.some(tag => tag.id === editingId)) editingId = undefined
    external = false
    loading.hidden = true
    root.hidden = false
    renderList()
  } catch {
    if (revision !== loadingRevision) return
    if (!root.hidden) showError(tr('刷新标签失败，请稍后重试。', 'Could not refresh tags. Try again.'))
    else {
      root.hidden = false
      loading.hidden = false
      loading.dataset.state = 'error'
      loading.textContent = tr('无法读取标签，请稍后重试。', 'Could not load tags. Try again.')
    }
  }
}

  back.onclick = () => { void nt.ui.go('page', { id: 'notes' }).catch(() => showError(tr('无法打开轻记，请重试。', 'Could not open Light Notes. Try again.'))) }
newName.addEventListener('input', () => { clearError(); updateCompose() })
async function addTag() {
  if (saving) return
  const text = newName.value.trim()
  const problem = problemWith(text)
  if (problem) { showError(problem); newName.focus(); return }
  const tag: Tag = { id: nt.id(), name: text, color: colors[catalog.items.length % colors.length] }
  const ok = await write({ ...catalog, items: [...catalog.items, tag] })
  if (!ok) return
  newName.value = ''
  updateCompose()
  renderList()
  const added = list.querySelector<HTMLElement>(`.tags-item[data-tag="${CSS.escape(tag.id)}"]`)
  added?.scrollIntoView({ block: 'nearest' })
  newName.focus({ preventScroll: true })
}
newName.addEventListener('keydown', e => {
  if (e.isComposing) return
  if (e.key === 'Enter') { e.preventDefault(); void addTag() }
})
submit.onclick = () => void addTag()
nt.on('context', () => {
  if (nt.context.language !== document.documentElement.lang) translate()
})
nt.on('data', () => {
  clearTimeout(refreshTimer)
  if (editingId) { external = true; return }
  refreshTimer = window.setTimeout(() => { if (!saving && !editingId) void load() }, 300)
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !saving && !editingId) void load()
})

translate()
root.hidden = true
void load()
