import { Notebook, ordered, noteSummary, listDateKind, type Note } from './notes'
import { noteGestures } from './gestures'

const book = new Notebook(nt.storage)
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const query = byId<HTMLInputElement>('query')
const title = byId<HTMLInputElement>('title')
const editor = byId<HTMLElement & { value: string }>('editor')
const preview = byId('preview')
const markdown = preview.querySelector('nt-markdown')!
const heading = byId('heading')
const addTitle = byId('addTitle')
const page = byId('page')
const saveStatus = byId('status')
const noText = byId('noText')
const results = byId('results')
const star = byId('star')
const wide = matchMedia('(min-width: 720px)')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const label = (el: HTMLElement, text: string) => {
  el.title = text
  el.setAttribute('aria-label', text)
}
const untitled = () => tr('未命名笔记', 'Untitled note')
const nameOf = (n: Note) => noteSummary(n).title || untitled()
let ready = false
let editing = false
let busy = false
let error = ''
let saveTimer: number | undefined
let refreshTimer: number | undefined
let offBack: (() => void) | undefined
let listScroll = 0
let menuOpen = false
let smallDate: Intl.DateTimeFormat, clock: Intl.DateTimeFormat, fullDate: Intl.DateTimeFormat

function setText(el: Element, text: string) {
  if (el.textContent !== text) el.textContent = text
}

function enter(el: HTMLElement, x: number) {
  if (reduced.matches || !el.animate) return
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
  query.placeholder = tr('搜索笔记', 'Search notes')
  query.setAttribute('aria-label', query.placeholder)
  title.placeholder = tr('标题（可选）', 'Title (optional)')
  title.setAttribute('aria-label', title.placeholder)
  editor.setAttribute('placeholder', tr('写点什么… 支持 Markdown', 'Start writing… Markdown supported'))
  editor.setAttribute('aria-label', tr('正文', 'Note text'))
  heading.setAttribute('aria-description', tr('按回车编辑标题', 'Press Enter to edit the title'))
  preview.setAttribute('aria-label', tr('正文，按回车编辑', 'Note text, press Enter to edit'))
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
  el.append(line, sub)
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

function updateRow(el: HTMLElement, n: Note, key: string, now: Date) {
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
  el.toggleAttribute('data-compact', !summary)
  setMatch(sub, summary, key)
}

function list(followMove = false) {
  const key = query.value.trim().toLowerCase()
  const now = new Date()
  const notes = ordered(book.saved.values(), key)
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
      updateRow(el, note, key, now)
      if (group.children[i] !== el) {
        group.insertBefore(el, group.children.item(i))
        if (followMove && el.hasAttribute('aria-current')) moved = el
      }
    })
  }
  for (const el of rows.values()) el.remove()
  byId('missing').hidden = !!notes.length || !query.value.trim()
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
  const tools = slots >= 1 ? `${left} | undo done` : '| done'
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
  } else if (!offBack) {
    offBack = nt.ui.onBack(() => { offBack = undefined; void back() })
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
    return true
  } catch (e) {
    const code = (e as { code?: string })?.code
    error = code === 'too_fast' ? tr('保存过于频繁，请稍后重试。', 'Too many writes. Try again shortly.')
      : tr('保存失败，请检查存储空间或复制笔记。', 'Save failed. Check storage or copy this note.')
    return false
  } finally {
    status(changed && !error && !book.dirty)
  }
}

let lastSave = 0
function change(fields: Parameters<Notebook['change']>[0]) {
  book.change(fields)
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

async function removeNote(note: Note, discard: boolean) {
  const message = discard ? tr('放弃未保存的修改？', 'Discard unsaved changes?')
    : tr(`删除「${nameOf(note).slice(0, 60)}」？此操作无法撤销。`, `Delete “${nameOf(note).slice(0, 60)}”? This cannot be undone.`)
  if (!(await nt.ui.confirm(message)) || !book.get(note.id)) return
  const active = book.current?.id === note.id
  if (discard && !active) return
  busy = true
  if (active) clearTimeout(saveTimer)
  byId('app').inert = active
  try {
    if (discard) book.current = book.saved.get(note.id)
    else await book.remove(note.id)
    if (active) {
      error = ''
      editing = false
      page.scrollTop = 0
    }
    render()
    if (active && !wide.matches) results.scrollTop = listScroll
  } catch {
    if (active && book.dirty) void flush()
    await nt.ui.toast(tr('删除失败，请重试', 'Delete failed. Try again.'))
  }
  finally { byId('app').inert = false; busy = false }
}

// nt.ui.choose only accepts plain labels, so it cannot mark the destructive item.
async function chooseAction(choices: { value: string; label: string }[], at: HTMLElement) {
  const popup = document.createElement('dialog')
  popup.className = 'note-actions'
  popup.setAttribute('aria-label', byId('more').title)
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  const buttons = choices.map(({ value, label }) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.value = value
    button.textContent = label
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
    else if (e.target instanceof HTMLButtonElement) popup.close(e.target.value)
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
    const x = at === byId('more') ? r.right - width : r.left
    const y = r.bottom + 4 + height <= innerHeight - 8 ? r.bottom + 4 : r.top - height - 4
    popup.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`
    popup.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`
  }
  const off = nt.ui.onBack(() => popup.close())
  document.body.append(popup)
  try {
    popup.showModal()
    position()
    window.addEventListener('resize', position)
    await new Promise<void>(resolve => { popup.onclose = () => resolve() })
    return popup.returnValue
  } finally {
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
  else if (error) choices.push({ value: 'discard', label: tr('放弃未保存的修改', 'Discard unsaved changes') })
  choices.push({ value: 'delete', label: tr('删除笔记', 'Delete note') })
  menuOpen = true
  at.toggleAttribute('data-menu', true)
  try {
    const action = await chooseAction(choices, at)
    const note = book.get(id)
    if (!action || !note) return
    if (action === 'copy') {
      const text = note.title.trim() ? `# ${note.title.trim()}\n\n${note.body}` : note.body
      try {
        await nt.device.copy(text)
        await nt.ui.toast(tr('已复制', 'Copied'))
      } catch { await nt.ui.toast(tr('复制失败', 'Copy failed')) }
    } else if (action === 'star') {
      if (id === book.current?.id) {
        change({ starred: !target.starred })
        await flush()
      } else {
        await book.setStar(id, !target.starred)
        list()
      }
    } else if (action === 'delete' || action === 'discard') {
      await removeNote(note, action === 'discard')
    }
  } catch { await nt.ui.toast(tr('操作失败，请重试', 'Action failed. Try again.')) }
  finally { at.removeAttribute('data-menu'); menuOpen = false }
}

async function refresh() {
  try {
    await book.refresh()
    if (!ready) { ready = true; translate() }
  } catch {
    if (ready) void nt.ui.toast(tr('刷新笔记失败', 'Could not refresh notes'))
  }
  render()
}

noteGestures(results, openNote, actions)
query.oninput = () => { list(); results.scrollTop = 0 }
byId('first').onclick = () => void (ready ? openNote() : refresh())
byId('add').onclick = () => void openNote()
byId('more').onclick = () => { if (book.current) void actions(book.current.id, byId('more')) }
star.onclick = () => { if (book.current) change({ starred: !book.current.starred }) }
byId('retry').onclick = flush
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
  if (e.target.closest('#editor, #title, #star, #more, #problem, #add, nt-row')) return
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
