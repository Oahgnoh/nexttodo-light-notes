import { Notebook, ordered, noteSummary, noteMarkdown, listDateKind, capacityLevel, STORAGE_LIMIT, exportEntries, mergedExport, zipEntries, type CapacityLevel, type Note } from './notes'
import { noteGestures } from './gestures'
import { tagIndex, type Tag } from './tags'
import { renderTags, tagPicker, tagDot, tagPill } from './tag-ui'
import { confirmDialog } from './confirm'
import { createTagManager } from './manager'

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
const libraryMore = byId('libraryMore')
const capacityInfo = byId('capacityInfo')
const capacityMeter = byId('capacityMeter')
const exportReady = byId<HTMLDialogElement>('exportReady')
const backupFallback = byId<HTMLTextAreaElement>('backupFallback')
const zipButton = byId<HTMLButtonElement>('saveZip')
const copyButton = byId<HTMLButtonElement>('copyBackup')
const tagsPage = byId('tagsPage')
const wide = matchMedia('(min-width: 720px)')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const label = (el: HTMLElement, text: string) => {
  el.title = text
  el.setAttribute('aria-label', text)
}
const untitled = () => tr('未命名笔记', 'Untitled note')
const nameOf = (n: Note) => noteSummary(n).title || untitled()
const tagManager = createTagManager(book, {
  onBack: () => void leaveManager(),
  onView: id => viewTag(id),
})
let ready = false
let editing = false
let busy = false
let error = ''
let saveTimer: number | undefined
let refreshTimer: number | undefined
let offBack: (() => void) | undefined
let listScroll = 0
let menuOpen = false
let tagsOpen = false
let managerOpen = false
let managerReturn: HTMLElement | undefined
let selectedTag: string | undefined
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
  label(libraryMore, tr('笔记库操作', 'Library actions'))
  label(byId('emptyMore'), libraryMore.title)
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
  setText(byId('zipLabel'), tr('保存 ZIP', 'Save ZIP'))
  setText(byId('copyLabel'), tr('复制合并 Markdown', 'Copy merged Markdown'))
  setText(byId('preparing'), tr('正在准备备份…', 'Preparing backup…'))
  setText(byId('capacityLabel'), tr('估算占用', 'Estimated use'))
  setText(byId('capacityHint'), tr('空间即将用满，请尽快备份。', 'Almost full. Back up your notes soon.'))
  label(byId('exportClose'), tr('关闭', 'Close'))
  label(byId('capacityClose'), tr('关闭容量提示', 'Close storage notice'))
  tagManager.translate()
  if (!capacityInfo.hidden) updateCapacityInfo()
}

function updateCapacityInfo() {
  const bytes = book.estimateBytes()
  const level = capacityLevel(bytes)
  const percent = Math.min(100, bytes / STORAGE_LIMIT * 100)
  const amount = bytes < 1024 ? `${bytes} B` : `${Math.floor(bytes / 1024 * 10) / 10} KB`
  setText(byId('capacityAmount'), `${amount} / 1 MB`)
  setText(byId('capacityPercent'), percent > 0 && percent < 1 ? '<1%' : `${Math.floor(percent)}%`)
  const exact = `${bytes.toLocaleString()} / ${STORAGE_LIMIT.toLocaleString()} B`
  capacityMeter.setAttribute('aria-valuemax', String(STORAGE_LIMIT))
  capacityMeter.setAttribute('aria-valuenow', String(Math.min(bytes, STORAGE_LIMIT)))
  capacityMeter.setAttribute('aria-valuetext', exact)
  capacityInfo.title = exact
  capacityMeter.style.setProperty('--used', `${percent}%`)
  byId('capacityWarning').hidden = level !== 'critical'
  capacityInfo.dataset.level = level
  return level
}

function announceCapacity() {
  const level = updateCapacityInfo()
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

const manualCopy = () => tr('无法自动复制，请从文本框中手动复制。', 'Automatic copy unavailable. Copy the text manually.')
async function copyText(text: string) {
  if (text.length > 200000 || (text.length > 100000 && [...text].length > 100000)) return false
  try { await nt.device.copy(text); return true } catch { return false }
}

function showBackup(backup: { blob: Blob; merged: string; count: number } | string, instruction = manualCopy()) {
  const message = byId('exportText')
  const feedback = (text: string, state = '') => {
    message.dataset.state = state
    setText(message, text)
  }
  const showText = (value: string) => {
    feedback(instruction, 'error')
    backupFallback.value = value
    backupFallback.hidden = false
    backupFallback.focus()
    backupFallback.select()
  }
  const off = nt.ui.onBack(() => exportReady.close())
  exportReady.onclose = () => {
    off()
    exportReady.onclose = null
    backupFallback.value = ''
    backupFallback.hidden = true
    zipButton.onclick = copyButton.onclick = null
  }
  const cleanup = exportReady.onclose
  const canSave = typeof nt.files?.save === 'function'
  setText(byId('exportTitle'), typeof backup === 'string' ? tr('保留笔记内容', 'Keep note text') : tr('导出全部笔记', 'Export all notes'))
  zipButton.hidden = typeof backup === 'string' || !canSave
  copyButton.hidden = typeof backup === 'string'
  zipButton.disabled = copyButton.disabled = false
  exportReady.showModal()
  if (typeof backup === 'string') return showText(backup)
  const count = tr(`共 ${backup.count} 篇笔记。`, `${backup.count} note${backup.count === 1 ? '' : 's'}. `)
  feedback(count + (canSave
    ? tr('ZIP 内每篇笔记单独保存为 Markdown 文件。', 'The ZIP includes a Markdown file for each note.')
    : tr('此设备请复制合并 Markdown。', 'Copy merged Markdown on this device.')))
  zipButton.onclick = async () => {
    if (zipButton.disabled) return
    zipButton.disabled = true
    try {
      // The host needs a fresh user gesture. Cancellation can also resolve normally.
      await nt.files.save(backup.blob, 'light-notes-backup.zip')
      if (exportReady.onclose === cleanup) feedback(tr('已发起保存，请检查目标位置。', 'Save requested. Check the destination.'))
    } catch {
      if (exportReady.onclose === cleanup) feedback(tr('保存失败，请重试或复制合并 Markdown。', 'Save failed. Retry or copy merged Markdown.'), 'error')
    } finally { if (exportReady.onclose === cleanup) zipButton.disabled = false }
  }
  copyButton.onclick = async () => {
    copyButton.disabled = true
    const copied = await copyText(backup.merged)
    if (exportReady.onclose !== cleanup) return
    copyButton.disabled = false
    if (copied) feedback(tr('合并 Markdown 已复制', 'Merged Markdown copied'), 'copied')
    else showText(backup.merged)
  }
}

async function prepareExport() {
  if (busy) return
  busy = true
  byId('app').inert = true
  const progress = byId('preparing')
  const delay = window.setTimeout(() => { progress.hidden = false }, 200)
  try {
    if (!(await flush())) return
    const notes = await book.snapshot()
    showBackup({ blob: zipEntries(exportEntries(notes, book.catalog)), merged: mergedExport(notes, book.catalog), count: notes.length })
  } catch (e) {
    await nt.ui.toast(e instanceof Error && e.message === 'storage_changed'
      ? tr('笔记在读取时发生变化，请稍后重试。', 'Notes changed while reading. Try again.')
      : tr('备份读取失败，未生成文件。', 'Backup read failed; no file was generated.'))
  } finally {
    clearTimeout(delay)
    progress.hidden = true
    byId('app').inert = false
    busy = false
  }
}

function filterBy(id?: string) {
  selectedTag = id
  listScroll = 0
  if (!wide.matches && book.current) void back()
  else search()
}

function showFilters(index: ReturnType<typeof tagIndex>) {
  if (!index.sorted.length || (selectedTag && !index.byId.has(selectedTag))) selectedTag = undefined
  filters.hidden = !index.sorted.length
  const chips = new Map(Array.from(filters.children, child => [child.getAttribute('data-tag') ?? undefined, child]))
  const all = tr('全部', 'All')
  const none = tr('无标签', 'Untagged')
  const options: (Tag | undefined)[] = [undefined, ...index.sorted, { id: '', name: none, color: 'gray' }]
  let reveal: Element | undefined
  for (const [i, tag] of options.entries()) {
    const id = tag?.id
    const chip = chips.get(id) ?? document.createElement('nt-chip')
    chips.delete(id)
    if (!chip.firstChild) {
      if (tag) chip.setAttribute('data-tag', tag.id)
      if (id) chip.append(tagDot(tag!))
      for (const cls of ['tag-name', 'tag-number']) {
        const part = document.createElement('span')
        part.className = cls
        chip.append(part)
      }
      chip.addEventListener('click', () => filterBy(selectedTag === id ? undefined : id))
    }
    if (id) (chip.firstElementChild as HTMLElement).dataset.color = tag!.color
    setText(chip.querySelector('.tag-name')!, tag?.name ?? all)
    setText(chip.lastElementChild!, String(tag ? index.counts.get(tag.id) : book.saved.size))
    const on = id === selectedTag
    if (on && !chip.hasAttribute('selected')) reveal = chip
    chip.toggleAttribute('selected', on)
    if (filters.children[i] !== chip) filters.insertBefore(chip, filters.children.item(i))
  }
  for (const old of chips.values()) old.remove()
  reveal?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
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
    if (!editing) return filterBy(id)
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
      counts: tagIndex(book.catalog.items, book.saved.values()).counts,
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
  const signature = JSON.stringify([nt.context.language, tags.length, ...tags.slice(0, 2)])
  if (strip.dataset.signature !== signature) {
    strip.dataset.signature = signature
    strip.replaceChildren(...tags.slice(0, 2).map(t => tagPill(t, () => filterBy(t.id))))
    if (tags.length > 2) {
      const extra = document.createElement('span')
      extra.className = 'tag-extra'
      extra.textContent = `+${tags.length - 2}`
      strip.append(extra)
    }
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
  byId('app').classList.toggle('split', split && !empty && !managerOpen)
  byId('start').hidden = managerOpen || !empty
  byId('emptyMore').hidden = !ready || managerOpen || !empty
  byId('library').hidden = managerOpen || empty || (!split && !!book.current)
  byId('detail').hidden = managerOpen || !book.current
  tagsPage.hidden = !managerOpen
  // The host renders Markdown asynchronously. Drop the previous article while
  // off screen so it cannot flash when the next note is opened on a phone.
  if (!book.current) markdown.removeAttribute('text')
  if (split || (!managerOpen && !book.current)) {
    offBack?.()
    offBack = undefined
  } else if (!offBack) {
    offBack = nt.ui.onBack(() => { offBack = undefined; void (managerOpen ? leaveManager() : back()) })
  }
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

async function openManager(at: HTMLElement) {
  if (busy || !await flush()) return
  managerReturn = at
  managerOpen = true
  tagsPage.scrollTop = 0
  tagManager.open()
  render()
  enter(tagsPage, wide.matches ? 6 : 16)
}

async function leaveManager(tagId?: string) {
  if (busy) return
  busy = true
  try {
    if (!await tagManager.close()) {
      render()
      byId('tagList').querySelector<HTMLInputElement>('.tags-editor:not([hidden]) .tags-name-input')?.focus()
      return
    }
    managerOpen = false
    if (tagId) {
      selectedTag = tagId
      query.value = ''
      editing = false
      if (wide.matches) {
        book.current = ordered(book.saved.values()).find(note => note.tagIds?.includes(tagId)) ?? book.current
      } else book.current = undefined
      listScroll = 0
    }
    render()
    if (tagId) results.scrollTop = 0
    else results.scrollTop = listScroll
    if (wide.matches && book.saved.size) {
      enter(byId('library'), -12)
      enter(byId('detail'), -12)
    } else enter(byId(book.saved.size ? 'library' : 'start'), -12)
    if (managerReturn?.isConnected) managerReturn.focus({ preventScroll: true })
    managerReturn = undefined
  } finally { busy = false }
}

const viewTag = (id: string) => leaveManager(id)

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
  if (!(await confirmDialog(message)) || !book.get(note.id)) return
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
      showBackup(noteMarkdown(confirmed), tr('无法确认删除结果，请先复制下方内容。', 'Could not verify deletion. Copy the text below to keep it.'))
      return
    }
    await nt.ui.toast(e instanceof Error && e.message === 'delete_conflict'
      ? tr('笔记已变化，请核对后重试。', 'Note changed. Review it and try again.')
      : tr('删除失败，请重试', 'Delete failed. Try again.'))
  }
  finally { byId('app').inert = false; busy = false }
}

const actionIcons: Record<string, string> = {
  copy: 'copy', star: 'star', discard: 'undo-2', delete: 'trash-2', capacity: 'info', export: 'download',
  tags: 'tag',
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
      else showBackup(text)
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

async function libraryActions(at: HTMLElement) {
  if (menuOpen || busy) return
  menuOpen = true
  at.toggleAttribute('data-menu', true)
  try {
    const action = await chooseAction([
      { value: 'tags', label: tr('标签管理', 'Manage tags') },
      { value: 'capacity', label: tr('容量估算', 'Storage estimate') },
      { value: 'export', label: tr('导出全部笔记', 'Export all notes') },
    ], at)
    if (action === 'tags') {
      await openManager(at)
    } else if (action === 'capacity') {
      updateCapacityInfo()
      capacityInfo.hidden = false
    } else if (action === 'export') {
      await prepareExport()
    }
  } finally {
    at.removeAttribute('data-menu')
    menuOpen = false
  }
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
    if (managerOpen) tagManager.sync(book.catalog)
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
for (const at of [libraryMore, byId('emptyMore')]) at.onclick = () => void libraryActions(at)
star.onclick = () => { if (book.current) change({ starred: !book.current.starred }) }
byId('retry').onclick = flush
byId('capacityClose').onclick = () => { capacityInfo.hidden = true }
byId('exportClose').onclick = () => exportReady.close()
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
  if (e.target.closest('#editor, #title, #noteTags, #tagFilters, #star, #more, #problem, #add, nt-row, #libraryMore, #capacityInfo, #exportReady')) return
  void finishEditing()
}, true)
document.addEventListener('keydown', e => {
  if (e.isComposing || !book.current) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void flush() }
})
function saveOnLeave() { if (book.dirty && !busy) void flush() }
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
  refreshTimer = window.setTimeout(refresh, 1500)
})
translate()
void refresh()
