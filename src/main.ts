import { Notebook, ordered, noteSummary, noteMarkdown, listDateKind, utf8Bytes, type CapacityLevel, type Note } from './notes'
import { updateCapacityInfo } from './capacity'
import { noteGestures } from './gestures'
import { tagIndex, type Color, type Tag } from './tags'
import { paintTag, renderTags, tagPicker, tagPill } from './tag-ui'

const book = new Notebook(nt.storage)
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const query = byId<HTMLInputElement>('query')
const title = byId<HTMLInputElement>('title')
const editor = byId<HTMLElement & { value: string }>('editor')
// NextTodo 1.9.1528 adds the formatting buttons with API 1.11; older hosts have no nt.format.toggle.
const canFormat = typeof (nt.format as { toggle?: unknown }).toggle === 'function'
const allTools = 'check bullet number outdent indent bold mark strike italic underline'
editor.setAttribute('tools', canFormat ? `${allTools} | undo done` : 'check bullet number outdent indent | undo done')
const preview = byId('preview')
const markdown = preview.querySelector('nt-markdown')!
const heading = byId('heading')
const addTitle = byId('addTitle')
const page = byId('page')
const saveStatus = byId('status')
const noText = byId('noText')
const results = byId('results')
const filters = byId('tagFilters')
const noteTags = byId('noteTags')
const star = byId('star')
const capacityInfo = byId('capacityInfo')
const wide = matchMedia('(min-width: 720px)')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const label = (el: HTMLElement, text: string) => {
  el.title = text
  el.setAttribute('aria-label', text)
}
const untitled = () => tr('未命名笔记', 'Untitled note')
const nameOf = (n: Note) => noteSummary(n).title || untitled()
type FilterOption = { id?: string; name: string; color: Color; count: number }
const maxVisibleFilters = 6
const recentFilterLimit = 5
let ready = false
let editing = false
let busy = false
let error = ''
let saveTimer: number | undefined
let refreshTimer: number | undefined
let offBack: (() => void) | undefined
let backTitle: string | undefined
let listScroll = 0
let menuOpen = false
let tagsOpen = false
let selectedTag: string | undefined
let recentTags: string[] = []
let filterOptions: FilterOption[] = []
let filterTrigger: HTMLButtonElement | undefined
let startupItem = nt.context.item
let smallDate: Intl.DateTimeFormat, clock: Intl.DateTimeFormat, fullDate: Intl.DateTimeFormat
let capacityNotice: CapacityLevel = 'ok'

function setText(el: Element, text: string) {
  if (el.textContent !== text) el.textContent = text
}

function enter(el: HTMLElement, x: number) {
  if (reduced.matches || !el.animate) return
  // A second selection should take over, not continue a previous slide.
  for (const animation of el.getAnimations()) animation.cancel()
  el.animate([{ transform: `translateX(${x}px)`, opacity: .84 }, { transform: 'none', opacity: 1 }],
    { duration: 190, easing: 'cubic-bezier(.2,.75,.25,1)' })
}

function translate() {
  const lang = nt.context.language
  document.documentElement.lang = lang
  document.title = tr('轻记', 'Light Notes')
  const locale = tr('zh-CN', 'en-US')
  smallDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
  fullDate = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' })
  const strings = {
    welcome: ready ? tr('还没有笔记', 'No notes yet') : tr('无法读取笔记', 'Could not load notes'),
    intro: ready ? tr('记下一个想法，或列一份清单。', 'Capture an idea or start a checklist.') : '',
    create: ready ? tr('新建笔记', 'New note') : tr('重新加载', 'Reload'),
    new: tr('新建', 'New'),
    addTitleLabel: tr('添加标题', 'Add title'),
    noMatch: tr('没有找到笔记', 'No matching notes'), hint: tr('换个关键词试试', 'Try another search'),
    noText: tr('添加正文', 'Add text'), retry: tr('重试', 'Retry'),
  }
  for (const [id, value] of Object.entries(strings)) setText(byId(id), value)
  label(byId('more'), tr('更多操作', 'More actions'))
  label(byId('add'), strings.new)
  query.placeholder = tr('搜索笔记', 'Search notes')
  query.setAttribute('aria-label', query.placeholder)
  label(byId('clearQuery'), tr('清空搜索', 'Clear search'))
  filters.setAttribute('aria-label', tr('按标签筛选', 'Filter by tag'))
  title.placeholder = tr('标题（可选）', 'Title (optional)')
  title.setAttribute('aria-label', title.placeholder)
  editor.setAttribute('placeholder', tr('写点什么… 支持 Markdown', 'Start writing… Markdown supported'))
  editor.setAttribute('aria-label', tr('正文', 'Note text'))
  heading.setAttribute('aria-description', tr('按回车编辑标题', 'Press Enter to edit the title'))
  preview.setAttribute('aria-label', tr('正文，按回车编辑', 'Note text, press Enter to edit'))
  label(byId('capacityClose'), tr('关闭容量提示', 'Close storage notice'))
  if (!capacityInfo.hidden) updateCapacityInfo(book.estimateBytes())
}

function announceCapacity() {
  const level = updateCapacityInfo(book.estimateBytes())
  const previous = capacityNotice
  capacityNotice = level
  if (level === previous) return
  if (level === 'critical') capacityInfo.hidden = false
  else if (previous === 'critical') capacityInfo.hidden = true
  else if (level === 'warning') void nt.ui.toast(tr('存储空间已使用至少 80%（估算）。', 'Storage is at least 80% full (estimate).'))
}

function icon(name: string) {
  const el = document.createElement('nt-icon')
  el.setAttribute('name', name)
  el.setAttribute('size', '17')
  el.setAttribute('aria-hidden', 'true')
  return el
}

async function copyText(text: string) {
  if (text.length > 200000 || (text.length > 100000 && [...text].length > 100000)) return false
  try { await nt.device.copy(text); return true } catch { return false }
}

async function showRecovery(text: string) {
  if (utf8Bytes(text) <= 80000) {
    await nt.ui.dialog('export', { title: tr('保留笔记内容', 'Keep note text'), args: { recovery: text } })
    return
  }
  const key = `recovery:${nt.id()}`
  try { await nt.storage.set(key, text) }
  catch {
    if (await copyText(text)) {
      await nt.ui.toast(tr('笔记内容已复制，请粘贴到安全的位置。', 'Note text copied. Paste it somewhere safe.'))
      return
    }
    throw new Error('recovery_failed')
  }
  try {
    await nt.ui.dialog('export', { title: tr('保留笔记内容', 'Keep note text'), args: { recoveryKey: key } })
  } finally { await nt.storage.remove(key).catch(() => {}) }
}

function filterBy(id?: string) {
  if (id !== undefined) recentTags = [id, ...recentTags.filter(other => other !== id)].slice(0, recentFilterLimit)
  selectedTag = id
  listScroll = 0
  if (!wide.matches && book.current) void back()
  else search()
}

function showFilters(index: ReturnType<typeof tagIndex>) {
  if (!index.sorted.length || (selectedTag !== undefined && (selectedTag === '' ? !index.counts.get('') : !index.byId.has(selectedTag)))) selectedTag = undefined
  const animate = !reduced.matches && !filters.hidden
  filters.hidden = !index.sorted.length
  filterOptions = [
    { id: undefined, name: tr('全部', 'All'), color: 'default', count: book.saved.size },
    ...index.sorted.map(({ id, name, color }) => ({ id, name, color, count: index.counts.get(id)! })),
    { id: '', name: tr('无标签', 'Untagged'), color: 'default', count: index.counts.get('')! },
  ]
  const optionKey = (id: string | undefined) => id ?? '__all__'
  const optionsById = new Map(filterOptions.map(option => [optionKey(option.id), option]))
  const visible: FilterOption[] = []
  const addVisible = (option: FilterOption | undefined) => {
    if (option && !visible.some(other => optionKey(other.id) === optionKey(option.id))) visible.push(option)
  }
  addVisible(optionsById.get('__all__'))
  addVisible(optionsById.get(optionKey(selectedTag)))
  for (const id of recentTags) addVisible(optionsById.get(optionKey(id)))
  for (const option of filterOptions) addVisible(option)
  const shown = visible.slice(0, maxVisibleFilters + 1)
  const hiddenCount = filterOptions.length - shown.length
  const chips = new Map(Array.from(filters.querySelectorAll<HTMLButtonElement>('button.tag-pill[data-filter-id]'), chip => [chip.dataset.filterId!, chip]))
  const more = filters.querySelector<HTMLButtonElement>('.tag-filter-more')
  more?.remove()
  let reveal: Element | undefined
  for (const [i, { id, name, color, count }] of shown.entries()) {
    const chip = chips.get(optionKey(id)) ?? document.createElement('button')
    chips.delete(optionKey(id))
    if (!chip.firstChild) {
      chip.type = 'button'
      chip.className = 'tag-pill'
      chip.dataset.filterId = optionKey(id)
      const label = document.createElement('span')
      label.className = 'tag-name'
      chip.append(label)
      chip.addEventListener('click', () => filterBy(selectedTag === id ? undefined : id))
    }
    if (chip.dataset.color !== color) paintTag(chip, color)
    setText(chip.firstElementChild!, name)
    chip.title = tr(`${name} · ${count} 篇笔记`, `${name} · ${count} ${count === 1 ? 'note' : 'notes'}`)
    chip.setAttribute('aria-label', chip.title)
    const on = id === selectedTag
    if (on && chip.getAttribute('aria-pressed') !== 'true') reveal = chip
    chip.setAttribute('aria-pressed', String(on))
    if (filters.children[i] !== chip) filters.insertBefore(chip, filters.children.item(i))
  }
  for (const old of chips.values()) old.remove()
  if (hiddenCount > 0) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tag-filter-more'
    button.append(icon('chevron-down'), document.createElement('span'), document.createElement('span'))
    setText(button.children[1], tr('更多标签', 'More tags'))
    setText(button.children[2], String(hiddenCount))
    button.setAttribute('aria-haspopup', 'dialog')
    button.setAttribute('aria-expanded', 'false')
    label(button, tr(`更多标签，${hiddenCount} 个`, `More tags, ${hiddenCount}`))
    button.addEventListener('click', () => void openFilterMenu())
    filters.append(button)
    filterTrigger = button
  } else filterTrigger = undefined
  reveal?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: animate ? 'smooth' : 'instant' })
}

async function openFilterMenu() {
  const at = filterTrigger ?? filters.querySelector<HTMLButtonElement>('.tag-filter-more')
  if (menuOpen || tagsOpen || busy || !at || !filterOptions.length) return
  const anchor = at
  menuOpen = true
  const popup = document.createElement('dialog')
  popup.className = 'tag-filter-menu'
  popup.id = 'tagFilterMenu'
  const title = document.createElement('h2')
  title.className = 'tag-filter-title'
  title.id = 'tagFilterTitle'
  title.textContent = tr('选择标签', 'Choose a tag')
  popup.setAttribute('aria-labelledby', title.id)
  popup.setAttribute('aria-modal', 'true')
  anchor.setAttribute('aria-controls', popup.id)

  const field = document.createElement('div')
  field.className = 'tag-filter-search'
  const searchInput = document.createElement('input')
  searchInput.type = 'search'
  searchInput.className = 'tag-filter-input'
  searchInput.placeholder = tr('搜索标签…', 'Search tags…')
  searchInput.setAttribute('aria-label', searchInput.placeholder)
  searchInput.autocomplete = 'off'
  searchInput.spellcheck = false
  const clear = document.createElement('button')
  clear.type = 'button'
  clear.className = 'icon-button tag-filter-clear'
  clear.append(icon('x'))
  label(clear, tr('清空标签搜索', 'Clear tag search'))
  field.append(icon('search'), searchInput, clear)

  const status = document.createElement('p')
  status.className = 'tag-filter-status'
  status.setAttribute('role', 'status')
  const list = document.createElement('div')
  list.className = 'tag-filter-options'
  list.setAttribute('role', 'group')
  list.setAttribute('aria-label', tr('标签选项', 'Tag options'))
  popup.append(title, field, status, list)

  const optionKey = (id: string | undefined) => id ?? '__all__'
  const find = (id: string | undefined) => filterOptions.find(option => optionKey(option.id) === optionKey(id))
  const recent = () => recentTags.map(id => find(id)).filter((option): option is FilterOption => !!option)
  let rows: HTMLButtonElement[] = []

  function choose(option: FilterOption) {
    filterBy(selectedTag === option.id ? undefined : option.id)
    popup.close()
  }

  function draw() {
    const key = searchInput.value.trim().toLocaleLowerCase()
    const matches = (option: FilterOption) => !key || option.name.toLocaleLowerCase().includes(key)
    const recentOptions = recent().filter(matches)
    const allOptions = filterOptions.filter(matches)
    const groups = [
      ...(recentOptions.length ? [{ title: tr('最近使用', 'Recently used'), options: recentOptions }] : []),
      { title: tr('全部标签', 'All tags'), options: allOptions },
    ]
    rows = []
    const content: Element[] = []
    for (const group of groups) {
      if (!group.options.length) continue
      const heading = document.createElement('h3')
      heading.className = 'tag-filter-group-title'
      heading.textContent = group.title
      content.push(heading)
      for (const option of group.options) {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'tag-filter-option'
        const on = option.id === selectedTag
        row.setAttribute('aria-pressed', String(on))
        const count = option.count
        const countText = tr(`${count} 篇`, `${count} ${count === 1 ? 'note' : 'notes'}`)
        const selectedText = on ? tr('，已选', ', selected') : ''
        row.setAttribute('aria-label', `${option.name} · ${countText}${selectedText}`)
        const swatch = document.createElement('span')
        swatch.className = 'tag-filter-swatch'
        paintTag(swatch, option.color)
        const name = document.createElement('span')
        name.className = 'tag-filter-option-name'
        name.textContent = option.name
        const countEl = document.createElement('span')
        countEl.className = 'tag-filter-option-count'
        countEl.textContent = countText
        const check = icon('check')
        check.classList.add('tag-filter-check')
        check.toggleAttribute('hidden', !on)
        row.append(swatch, name, countEl, check)
        row.onclick = () => choose(option)
        row.onkeydown = e => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const i = rows.indexOf(row)
          rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus()
        }
        rows.push(row)
        content.push(row)
      }
    }
    if (!rows.length) {
      const empty = document.createElement('p')
      empty.className = 'tag-filter-empty'
      empty.textContent = tr('没有匹配的标签', 'No matching tags')
      content.push(empty)
    }
    list.replaceChildren(...content)
    status.textContent = key ? tr(`找到 ${rows.length} 个标签`, `${rows.length} tags found`) : ''
    clear.hidden = !searchInput.value
  }

  function position() {
    if (!popup.open) return
    const vv = window.visualViewport
    const left = vv?.offsetLeft ?? 0
    const top = vv?.offsetTop ?? 0
    const width = vv?.width ?? innerWidth
    const height = vv?.height ?? innerHeight
    const r = anchor.getBoundingClientRect()
    const spaceBelow = Math.max(0, top + height - 8 - (r.bottom + 4))
    const spaceAbove = Math.max(0, r.top - 4 - (top + 8))
    popup.style.maxHeight = `${Math.max(180, Math.min(440, height - 16, Math.max(spaceBelow, spaceAbove)))}px`
    const w = popup.offsetWidth
    const h = popup.offsetHeight
    const below = h <= spaceBelow || spaceBelow >= spaceAbove
    const x = Math.max(left + 8, Math.min(r.left, left + width - w - 8))
    const y = Math.max(top + 8, Math.min(below ? r.bottom + 4 : r.top - h - 4, top + height - h - 8))
    popup.style.left = `${x}px`
    popup.style.top = `${y}px`
    popup.style.transformOrigin = `${r.left > x + w / 2 ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`
  }

  clear.onclick = () => { searchInput.value = ''; searchInput.focus({ preventScroll: true }); draw() }
  searchInput.oninput = draw
  searchInput.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return
      e.preventDefault()
      rows[e.key === 'ArrowDown' ? 0 : rows.length - 1].focus()
    }
  }
  popup.oncancel = e => { e.preventDefault(); popup.close() }
  popup.onclick = e => { if (e.target === popup) popup.close() }
  const off = nt.ui.onBack(() => popup.close())
  draw()
  document.body.append(popup)
  try {
    popup.showModal()
    position()
    anchor.setAttribute('aria-expanded', 'true')
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    window.visualViewport?.addEventListener('scroll', position)
    searchInput.focus({ preventScroll: true })
    await new Promise<void>(resolve => { popup.onclose = () => resolve() })
  } finally {
    anchor.setAttribute('aria-expanded', 'false')
    off()
    window.removeEventListener('resize', position)
    window.visualViewport?.removeEventListener('resize', position)
    window.visualViewport?.removeEventListener('scroll', position)
    popup.remove()
    menuOpen = false
    const nextTrigger = filters.querySelector<HTMLButtonElement>('.tag-filter-more')
    nextTrigger?.focus({ preventScroll: true })
  }
}

// Allow a vertical wheel to reach the end of the horizontal filter strip.
filters.addEventListener('wheel', e => {
  if (e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY || filters.scrollWidth <= filters.clientWidth) return
  e.preventDefault()
  filters.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 16 : 1)
}, { passive: false })

function displayNoteTags() {
  const note = book.current
  if (!note) return
  const tags = book.catalog.items.filter(t => note.tagIds?.includes(t.id))
  renderTags(noteTags, tags, id => {
    // Reading view: tags open editing just like the title and body do.
    if (!editing) { beginEditing(title); return }
    if (busy || menuOpen) return
    book.setTags((book.current?.tagIds ?? []).filter(other => other !== id))
    displayNoteTags()
    changed()
  }, editing ? at => void openTags(at) : undefined)
}

async function openTags(at: HTMLElement) {
  if (tagsOpen || menuOpen || busy || !book.current || !at.isConnected) return
  if (book.tagError) {
    await nt.ui.toast(tr('标签库读取失败，未修改标签。', 'Could not read tags. No changes made.'))
    return
  }
  const current = book.current
  tagsOpen = menuOpen = true
  try {
    await tagPicker({
      catalog: book.catalog,
      selected: current.tagIds ?? [],
      at,
      save: (expected, next) => book.updateCatalog(expected, next),
      onSelect: ids => {
        if (book.current?.id !== current.id) return
        book.setTags(ids)
        changed()
      },
    })
  } finally {
    tagsOpen = menuOpen = false
    displayNoteTags()
    noteTags.querySelector<HTMLElement>('.tag-add')?.focus({ preventScroll: true })
    // Pick up storage events deferred while the picker owned the back stack.
    // A refresh can redraw the labels, so put focus back if that replaced the button.
    void refresh().then(() => {
      if (editing && !menuOpen && !tagsOpen && (!document.activeElement || document.activeElement === document.body)) {
        noteTags.querySelector<HTMLElement>('.tag-add')?.focus({ preventScroll: true })
      }
    })
  }
}

function newRow(id: string) {
  const el = document.createElement('nt-row')
  el.dataset.note = id
  el.setAttribute('clickable', '')
  el.setAttribute('aria-haspopup', 'menu')
  const line = document.createElement('span')
  line.className = 'line'
  line.append(star.querySelector('svg')!.cloneNode(true), document.createElement('strong'), document.createElement('time'))
  const sub = document.createElement('span')
  sub.slot = 'sub'
  sub.className = 'snippet'
  const tags = document.createElement('span')
  tags.slot = 'sub'
  tags.className = 'row-tags'
  // Native rows translate Space and Enter into an open-note action.
  tags.onkeydown = e => e.stopPropagation()
  el.append(line, sub, tags)
  return el
}

function setMatch(el: HTMLElement, text: string, key: string) {
  const at = key ? text.toLowerCase().indexOf(key) : -1
  if (at < 0) {
    if (el.firstElementChild || el.textContent !== text) el.textContent = text
    return
  }
  const hit = document.createElement('mark')
  hit.textContent = text.slice(at, at + key.length)
  el.replaceChildren(text.slice(0, at), hit, text.slice(at + key.length))
}

function updateRow(el: HTMLElement, n: Note, key: string, now: Date, tags: Tag[]) {
  el.toggleAttribute('chevron', !wide.matches)
  if (wide.matches && book.current?.id === n.id) el.setAttribute('aria-current', 'true')
  else el.removeAttribute('aria-current')
  el.querySelector('svg')!.toggleAttribute('hidden', !n.starred)
  const kind = listDateKind(n.updated, now)
  const { title, summary } = noteSummary(n, key)
  const name = el.querySelector('strong')!
  const time = el.querySelector('time')!
  name.title = title || untitled()
  time.title = `${fullDate.format(n.updated)} ${clock.format(n.updated)}`
  setMatch(name, name.title, title ? key : '')
  setText(time, kind === 'yesterday' ? tr('昨天', 'Yesterday')
    : (kind === 'today' ? clock : kind === 'full' ? fullDate : smallDate).format(n.updated))
  const sub = el.querySelector<HTMLElement>('.snippet')!
  sub.hidden = !summary
  el.toggleAttribute('data-compact', !summary && !tags.length)
  setMatch(sub, summary, key)
  const strip = el.querySelector<HTMLElement>('.row-tags')!
  strip.hidden = !tags.length
  const signature = JSON.stringify([nt.context.language, tags])
  if (strip.dataset.signature !== signature) {
    strip.dataset.signature = signature
    strip.replaceChildren(...tags.map(t => tagPill(t, () => filterBy(t.id))))
  }
}

function list(followMove = false) {
  const key = query.value.trim().toLowerCase()
  const now = new Date()
  const index = tagIndex(book.catalog.items, book.saved.values())
  showFilters(index)
  const notes = ordered(book.saved.values(), key).filter(n => index.matches(n, selectedTag))
  let moved: HTMLElement | undefined
  // Keep native rows alive across save echoes, so focus and long presses survive.
  const rows = new Map(Array.from(results.querySelectorAll<HTMLElement>('nt-row'), el => [el.dataset.note!, el]))
  for (const starred of [true, false]) {
    const group = byId(starred ? 'stars' : 'recent')
    const items = notes.filter(n => n.starred === starred)
    group.hidden = !items.length
    const heading = starred ? tr('星标', 'Starred') : tr('最近编辑', 'Recent')
    if (group.getAttribute('label') !== heading) group.setAttribute('label', heading)
    items.forEach((note, i) => {
      const el = rows.get(note.id) ?? newRow(note.id)
      rows.delete(note.id)
      updateRow(el, note, key, now, index.visible(note).map(id => index.byId.get(id)!))
      if (group.children[i] !== el) {
        group.insertBefore(el, group.children.item(i))
        if (followMove && el.hasAttribute('aria-current')) moved = el
      }
    })
  }
  for (const el of rows.values()) el.remove()
  byId('missing').hidden = !!notes.length || (!query.value.trim() && selectedTag === undefined)
  setText(byId('hint'), selectedTag !== undefined ? tr('换个标签或清空筛选试试', 'Try another tag or clear the filter') : tr('换个关键词试试', 'Try another search'))
  moved?.scrollIntoView({ block: 'nearest' })
}

const starLabel = (n: Note) => n.starred ? tr('取消星标', 'Unstar') : tr('添加星标', 'Star')

function status(saved = false) {
  const n = book.current
  if (!n) return
  const size = n.body.length
  setText(byId('count'), tr(`${size} 字符`, `${size} character${size === 1 ? '' : 's'}`))
  setText(byId('date'), `${fullDate.format(n.updated)} ${clock.format(n.updated)}`)
  // Fade only a real save. Rendering the storage echo must not replay it.
  if (saved) saveStatus.dataset.saved = n.id
  if (error || book.dirty || saveStatus.dataset.saved !== n.id) delete saveStatus.dataset.saved
  setText(saveStatus, error ? tr('未保存', 'Unsaved') : book.dirty ? tr('保存中…', 'Saving…')
    : saveStatus.dataset.saved ? tr('已保存', 'Saved') : book.saved.has(n.id) ? '' : tr('自动保存', 'Auto-save'))
  byId('problem').hidden = !error
  byId('reason').textContent = error
  star.setAttribute('aria-pressed', String(n.starred))
  label(star, starLabel(n))
}

function showNote() {
  const n = book.current
  if (!n) return
  displayNoteTags()
  title.hidden = editor.hidden = !editing
  heading.hidden = editing || !n.title.trim()
  addTitle.hidden = editing || !heading.hidden
  preview.hidden = editing || !n.body.trim()
  noText.hidden = editing || !preview.hidden
  if (editing) {
    // Fit the toolbar before the first visible frame, not a resize callback later.
    updateTools()
    if (title.value !== n.title) title.value = n.title
    // Reassigning the native editor resets its undo history and selection.
    if (editor.value !== n.body) editor.value = n.body
  } else {
    setText(heading, n.title.trim())
    if (markdown.getAttribute('text') !== n.body) markdown.setAttribute('text', n.body)
  }
  status()
}

// The native toolbar has 44px touch targets. Keep Done visible even on narrow phones.
const finePointer = matchMedia('(pointer: fine)')
function updateTools() {
  const width = editor.clientWidth
  if (!width) return
  // Reserve the text button, gap and side padding before fitting the icons.
  const slots = Math.floor((width - 82) / (finePointer.matches ? 32 : 44))
  const left = slots >= 6 ? 'check bullet number outdent indent'
    : slots >= 4 ? 'check bullet number' : slots >= 3 ? 'check bullet' : slots >= 2 ? 'check' : ''
  // Keep the host's own order so familiar tools stay where users expect; the native row scrolls when narrow.
  const tools = canFormat ? `${allTools} | undo done` : slots >= 1 ? `${left} | undo done` : '| done'
  // Rebuild just the native tools when the host changes language, not its undo stack.
  if (editor.getAttribute('tools') !== tools || editor.lang !== nt.context.language) {
    editor.lang = nt.context.language
    editor.setAttribute('tools', tools)
  }
}
new ResizeObserver(updateTools).observe(editor)
finePointer.addEventListener('change', updateTools)

let displayedId: string | undefined
let stopFollowing: (() => void) | undefined

// The native editor keeps its own selection but exposes no caret API. Anchor a
// tap to the same relative line, or preserve scroll progress for keyboard/Done.
function switchView(toEdit: boolean, tapY?: number) {
  stopFollowing?.()
  const before = preview.getBoundingClientRect()
  const anchor = tapY !== undefined && before.height ? (tapY - before.top) / before.height : null
  const progress = page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight)
  editing = toEdit
  showNote()
  const target = toEdit ? editor : preview
  if (target.hidden || (!progress && anchor === null)) return

  const follow = () => {
    if (anchor === null) {
      page.scrollTop = progress * (page.scrollHeight - page.clientHeight)
    } else {
      const rect = editor.getBoundingClientRect()
      const textHeight = Math.max(0, rect.height - (finePointer.matches ? 32 : 44))
      page.scrollTop += rect.top + anchor * textHeight - Math.min(tapY!, page.getBoundingClientRect().bottom - 64)
    }
  }
  // Both Markdown rendering and native textarea measurement can finish later.
  // Stop correcting as soon as the user scrolls or starts typing.
  const resize = new ResizeObserver(follow)
  const events = new AbortController()
  const stop = () => {
    clearTimeout(deadline)
    resize.disconnect()
    events.abort()
    stopFollowing = undefined
  }
  const deadline = window.setTimeout(stop, 1200)
  stopFollowing = stop
  for (const event of ['pointerdown', 'keydown', 'input', 'wheel', 'touchmove']) {
    document.addEventListener(event, stop, { capture: true, passive: true, signal: events.signal })
  }
  resize.observe(target)
  resize.observe(page)
  follow()
}

function beginEditing(field: HTMLElement, tapY?: number) {
  if (!book.current || editing || busy || menuOpen) return
  switchView(true, tapY)
  field.focus({ preventScroll: true })
}

async function finishEditing(fromDone?: 'pointer' | 'keyboard') {
  const id = book.current?.id
  const focused = document.activeElement
  if (!editing || !id || busy || !(await flush())) return
  if (!editing || book.current?.id !== id || book.dirty) return
  if (!book.saved.has(id)) return back()
  const restoreFocus = fromDone && document.activeElement === focused
  switchView(false)
  const body = preview.hidden ? noText : preview
  if (restoreFocus) {
    body.focus({ preventScroll: true })
    // Text inputs can pass their focus ring on to the entire note after a tap.
    if (fromDone === 'pointer' && document.activeElement === body) {
      body.setAttribute('data-pointer-focus', '')
      body.addEventListener('blur', () => body.removeAttribute('data-pointer-focus'), { once: true })
    }
  }
  if (!reduced.matches) body.animate?.([{ opacity: .82 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' })
}

function render() {
  const split = wide.matches
  if (split && !book.current) book.current = ordered(book.saved.values())[0]
  if (displayedId !== book.current?.id) {
    displayedId = book.current?.id
    stopFollowing?.()
    page.scrollTop = 0
    editor.value = ''
    delete saveStatus.dataset.saved
  }
  const empty = !book.saved.size && !book.current
  byId('app').hidden = false
  byId('app').classList.toggle('split', split && !empty)
  byId('start').hidden = !empty
  byId('library').hidden = empty || (!split && !!book.current)
  byId('detail').hidden = !book.current
  // The host renders Markdown asynchronously. Drop the previous article while
  // off screen so it cannot flash when the next note is opened on a phone.
  if (!book.current) markdown.removeAttribute('text')
  if (split || !book.current) {
    offBack?.()
    offBack = undefined
    backTitle = undefined
  } else watchBack()
  if (!byId('library').hidden) list()
  showNote()
}

async function flush() {
  clearTimeout(saveTimer)
  const changed = book.dirty
  try {
    await book.save()
    error = ''
    if (changed && !byId('library').hidden) list(!busy)
    if (changed) announceCapacity()
    return true
  } catch (e) {
    const code = (e as { code?: string })?.code
    error = e instanceof Error && e.message === 'note_conflict'
      ? tr('笔记已在别处更改。请放弃未保存的修改，刷新后再添加标签。', 'Note changed elsewhere. Discard unsaved changes and refresh before tagging.')
      : code === 'too_fast' ? tr('保存过于频繁，请稍后重试。', 'Too many writes. Try again shortly.')
      : tr('保存失败，请检查存储空间或复制笔记。', 'Save failed. Check storage or copy this note.')
    return false
  } finally {
    status(changed && !error && !book.dirty)
  }
}

let lastSave = 0
function change(fields: Parameters<Notebook['change']>[0]) {
  book.change(fields)
  changed()
}

function changed() {
  if (!book.dirty) error = ''
  status()
  clearTimeout(saveTimer)
  if (!book.dirty) return
  // Trailing save, with regular checkpoints even during uninterrupted typing.
  const delay = Math.max(1200 - (Date.now() - lastSave), Math.min(650, 4000 - (Date.now() - lastSave)))
  saveTimer = window.setTimeout(() => { lastSave = Date.now(); void flush() }, Math.max(0, delay))
}

async function openNote(id?: string) {
  if (busy || menuOpen || (id && id === book.current?.id)) return
  busy = true
  try {
    if (!(await flush())) return
    listScroll = id ? results.scrollTop : 0
    if (!id) {
      query.value = ''
      selectedTag = undefined
      book.current = { id: nt.id(), title: '', body: '', updated: Date.now(), starred: false }
    } else book.current = book.saved.get(id)
    editing = !id
    render()
    enter(byId(wide.matches ? 'page' : 'detail'), wide.matches ? 6 : 16)
    if (editing) editor.focus({ preventScroll: true })
  } finally { busy = false }
}

async function back() {
  if (busy) return
  busy = true
  if (await flush()) {
    book.current = undefined
    editing = false
  }
  busy = false
  render()
  if (!book.current) {
    results.scrollTop = listScroll
    enter(byId(book.saved.size ? 'library' : 'start'), -12)
  }
}

function watchBack() {
  const title = tr('笔记详情', 'Note details')
  if (offBack && backTitle === title) return
  offBack?.()
  backTitle = title
  offBack = nt.ui.onBack(() => { offBack = undefined; backTitle = undefined; void back() }, { title })
}

async function removeNote(note: Note, discard: boolean) {
  const active = book.current?.id === note.id
  const confirmed = book.saved.get(note.id)
  if (discard && (!active || !book.dirty)) return
  if (active && !discard && book.dirty) {
    await nt.ui.toast(tr('请先保存或明确放弃未保存的修改。', 'Save or explicitly discard the unsaved changes first.'))
    return
  }
  if (!discard && !confirmed) return
  const message = discard ? tr('放弃未保存的修改？', 'Discard unsaved changes?')
    : tr(`删除「${nameOf(note).slice(0, 60)}」？`, `Delete “${nameOf(note).slice(0, 60)}”?`)
  if (!(await nt.ui.confirm(message)) || !book.get(note.id)) return
  if (active && (book.current?.id !== note.id || (discard && book.current !== note))) return
  busy = true
  if (active) clearTimeout(saveTimer)
  byId('app').inert = active
  try {
    if (discard) {
      await book.discard(note)
      await book.refresh()
    }
    else await book.remove(note.id, confirmed)
    if (active) {
      error = ''
      editing = false
      page.scrollTop = 0
    }
    render()
    if (active && !wide.matches) results.scrollTop = listScroll
    announceCapacity()
  } catch (e) {
    if (active && book.dirty) void flush()
    if (confirmed && e instanceof Error && e.message === 'delete_unverified') {
      await showRecovery(noteMarkdown(confirmed))
      return
    }
    await nt.ui.toast(e instanceof Error && e.message === 'delete_conflict'
      ? tr('笔记已变化，请核对后重试。', 'Note changed. Review it and try again.')
      : tr('删除失败，请重试', 'Delete failed. Try again.'))
  }
  finally { byId('app').inert = false; busy = false }
}

const actionIcons: Record<string, string> = {
  copy: 'copy', star: 'star', discard: 'undo-2', delete: 'trash-2',
}

// nt.ui.choose only accepts plain labels, so it cannot mark the destructive item.
async function chooseAction(choices: { value: string; label: string }[], at: HTMLElement) {
  const popup = document.createElement('dialog')
  popup.className = 'note-actions'
  popup.setAttribute('aria-label', at.title || tr('笔记操作', 'Note actions'))
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  const buttons = choices.map(({ value, label }) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.value = value
    button.append(icon(actionIcons[value]), label)
    button.setAttribute('role', 'menuitem')
    return button
  })
  menu.append(...buttons)
  popup.append(menu)
  // Releasing the long press that opened the menu can click its new backdrop.
  let pressed: EventTarget | null = null
  popup.onpointerdown = e => { pressed = e.target }
  popup.onclick = e => {
    if (e.detail && pressed !== e.target) return
    if (e.target === popup) popup.close()
    else if (e.target instanceof Element) {
      const button = e.target.closest('button')
      if (button) popup.close(button.value)
    }
  }
  popup.onkeydown = e => {
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const last = buttons.length - 1
    const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : e.key === 'ArrowUp' ? (i + last) % buttons.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1
    if (next < 0) return
    e.preventDefault()
    buttons[next].focus()
  }
  const position = () => {
    const r = at.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = popup
    const right = at.classList.contains('icon-button')
    const below = r.bottom + 4 + height <= innerHeight - 8
    const x = right ? r.right - width : r.left
    const y = below ? r.bottom + 4 : r.top - height - 4
    popup.style.transformOrigin = `${right ? 'right' : 'left'} ${below ? 'top' : 'bottom'}`
    popup.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`
    popup.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`
  }
  const off = nt.ui.onBack(() => popup.close())
  document.body.append(popup)
  try {
    popup.showModal()
    position()
    at.setAttribute('aria-expanded', 'true')
    window.addEventListener('resize', position)
    await new Promise<void>(resolve => { popup.onclose = () => resolve() })
    return popup.returnValue
  } finally {
    at.setAttribute('aria-expanded', 'false')
    window.removeEventListener('resize', position)
    popup.remove()
    off()
  }
}

async function actions(id: string, at: HTMLElement) {
  const target = book.get(id)
  if (!target || menuOpen || busy) return
  const fromList = at !== byId('more')
  const choices = [{ value: 'copy', label: tr('复制 Markdown', 'Copy Markdown') }]
  if (fromList) choices.push({ value: 'star', label: starLabel(target) })
  if (book.dirty && id === book.current?.id) choices.push({ value: 'discard', label: tr('放弃未保存的修改', 'Discard unsaved changes') })
  if (book.saved.has(id)) choices.push({ value: 'delete', label: tr('删除笔记', 'Delete note') })
  menuOpen = true
  at.toggleAttribute('data-menu', true)
  try {
    const action = await chooseAction(choices, at)
    const note = book.get(id)
    if (!action || !note) return
    if (action === 'copy') {
      const text = noteMarkdown(note)
      if (await copyText(text)) await nt.ui.toast(tr('已复制', 'Copied'))
      else await showRecovery(text)
    } else if (action === 'star') {
      if (id === book.current?.id) {
        change({ starred: !target.starred })
        await flush()
      } else {
        await book.setStar(id, !target.starred)
        list()
        announceCapacity()
      }
    } else if (action === 'delete' || action === 'discard') {
      await removeNote(note, action === 'discard')
    }
  } catch { await nt.ui.toast(tr('操作失败，请重试', 'Action failed. Try again.')) }
  finally { at.removeAttribute('data-menu'); menuOpen = false }
}

async function refresh() {
  if (tagsOpen) return
  try {
    if (!await book.refresh()) return
    if (startupItem !== undefined) {
      const item = startupItem
      startupItem = undefined
      if (item.startsWith('tag:') && item.length > 4) selectedTag = item.slice(4)
    }
    if (!ready) { ready = true; translate() }
    announceCapacity()
  } catch {
    if (ready) void nt.ui.toast(tr('刷新笔记失败', 'Could not refresh notes'))
  }
  render()
}

noteGestures(results, openNote, actions)
function search() {
  list()
  results.scrollTop = 0
}
query.oninput = search
byId('clearQuery').onclick = () => {
  query.value = ''
  query.focus({ preventScroll: true })
  search()
}
byId('first').onclick = () => void (ready ? openNote() : refresh())
byId('add').onclick = () => void openNote()
byId('more').onclick = () => { if (book.current) void actions(book.current.id, byId('more')) }
star.onclick = () => { if (book.current) change({ starred: !book.current.starred }) }
byId('retry').onclick = flush
byId('capacityClose').onclick = () => { capacityInfo.hidden = true }
title.oninput = () => change({ title: title.value })
title.onkeydown = e => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); editor.focus() }
}
editor.oninput = () => change({ body: editor.value })
// The native editor emits Done during click, without forwarding the input type.
let pointerDone = false
editor.addEventListener('click', e => { pointerDone = e.detail > 0 }, true)
editor.addEventListener('done', () => void finishEditing(pointerDone ? 'pointer' : 'keyboard'))
// Tab away: save without closing. Done and outside clicks also end the edit.
for (const field of [title, editor]) field.addEventListener('blur', e => {
  if (e.relatedTarget && e.relatedTarget !== title && e.relatedTarget !== editor) saveOnLeave()
})
noText.onclick = () => beginEditing(editor)
addTitle.onclick = () => beginEditing(title)

// The focusable wrapper keeps Enter on a link distinct from Enter on the note.
// nt-markdown handles links and ticks inside its closed shadow root. A tick
// fires change before the original click bubbles back to the host.
let ticked = false
preview.addEventListener('click', () => { ticked = false }, true)
markdown.addEventListener('change', e => {
  ticked = true
  change({ body: (e as CustomEvent<{ text: string }>).detail.text })
})
for (const el of [heading, preview]) {
  const field = el === heading ? title : editor
  el.addEventListener('click', e => {
    if (e.defaultPrevented || (el === preview && ticked) || window.getSelection()?.toString()) return
    beginEditing(field, el === preview && e.detail ? e.clientY : undefined)
  })
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || e.target !== el) return
    e.preventDefault()
    beginEditing(field)
  })
}

// Exit on a deliberate outside click, not blur: scrolling, selecting text,
// opening the menu or using the native list tools must not dismiss the editor.
let pressedInField = false
document.addEventListener('pointerdown', e => {
  pressedInField = e.target === editor || e.target === title
}, true)
document.addEventListener('click', e => {
  const fromField = pressedInField
  pressedInField = false
  if (!editing || menuOpen || fromField || !(e.target instanceof Element)) return
  if (e.target.closest('#editor, #title, #noteTags, #tagFilters, #star, #more, #problem, #add, nt-row, #capacityInfo')) return
  void finishEditing()
}, true)
document.addEventListener('keydown', e => {
  if (e.isComposing || !book.current) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void flush() }
})
function saveOnLeave() { if (book.dirty && !busy) void flush() }
// The host opens Settings in a separate frame, without hiding this document.
window.addEventListener('blur', saveOnLeave)
window.addEventListener('pagehide', saveOnLeave)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) saveOnLeave()
  else void refresh()
})
wide.addEventListener('change', render)
nt.on('context', () => {
  if (nt.context.language !== document.documentElement.lang) { translate(); render() }
})
nt.on('data', () => {
  clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(refresh, 250)
})
translate()
void refresh()
