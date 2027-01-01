import { groupedTags, nameKey, tagIndex, tagName, tagTitle, type Catalog } from './tags'
import type { Notebook } from './notes'
import { icon, paintTag } from './tag-ui'
import './manager.css'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const byId = (id: string) => document.getElementById(id)!

export function createTagManager(book: Notebook, refresh: () => Promise<void>) {
  const search = document.querySelector<HTMLInputElement>('#tagSearch')!
  const list = byId('tagList')
  const notice = byId('tagError')
  const closed = new Set<string>()
  let catalog = book.catalog
  let busy = false

  // The settings iframe grows with its contents. Let the host position the editor
  // over the whole window, including when the selected row is far down the list.
  async function open(title: string, args: Record<string, string>) {
    if (busy) return
    notice.hidden = true
    busy = true
    try {
      const saved = await nt.ui.dialog('tag', { title, args })
      if (saved) {
        search.value = ''
        if (typeof saved === 'string') closed.delete(saved)
        await refresh()
      }
    } catch {
      notice.textContent = tr('无法打开标签设置，请重试。', 'Could not open tag settings. Try again.')
      notice.hidden = false
    } finally { busy = false }
  }

  function groupHeading(group: string, count: number, rows: HTMLElement) {
    const header = document.createElement('div')
    header.className = 'tags-group'
    const fold = document.createElement('button')
    const name = document.createElement('span')
    name.textContent = group || tr('未分组', 'Ungrouped')
    name.className = 'tag-name'
    const total = document.createElement('span')
    total.textContent = tr(`${count} 个`, String(count))
    fold.append(icon('chevron-right', 15), name, total)
    function toggle() {
      rows.hidden = closed.has(group)
      fold.setAttribute('aria-expanded', String(!rows.hidden))
    }
    fold.onclick = () => {
      if (closed.has(group)) closed.delete(group)
      else closed.add(group)
      toggle()
    }
    toggle()
    header.append(fold)
    if (group) {
      const edit = document.createElement('button')
      edit.setAttribute('aria-label', tr(`编辑分组「${group}」`, `Edit group “${group}”`))
      edit.append(icon('ellipsis', 18))
      edit.onclick = () => void open(tr('编辑分组', 'Edit group'), { group })
      header.append(edit)
    }
    return header
  }

  function draw() {
    const { items } = catalog
    byId('createGroup').hidden = !items.length
    search.parentElement!.hidden = items.length <= 12
    if (items.length <= 12) search.value = ''
    const query = nameKey(tagName(search.value))
    const counts = tagIndex(items, book.saved.values()).counts
    const groups = groupedTags(items)
    const named = !query && [...groups.keys()].some(Boolean)
    const content = document.createDocumentFragment()
    const sections = query ? [['', items.filter(t => nameKey(t.name).includes(query))] as const] : groups
    for (const [group, tags] of sections) {
      if (!tags.length) continue
      const rows = document.createElement('div')
      rows.className = 'tags-list'
      if (named) content.append(groupHeading(group, tags.length, rows))
      for (const tag of tags) {
        const row = document.createElement('button')
        row.className = 'tags-row'
        row.dataset.tag = tag.id
        row.title = tagTitle(tag.name)
        row.setAttribute('aria-haspopup', 'dialog')
        const dot = document.createElement('span')
        dot.className = 'tag-dot'
        paintTag(dot, tag.color)
        const label = document.createElement('span')
        label.className = 'tag-name'
        label.textContent = row.title
        const value = document.createElement('span')
        value.className = 'tags-count'
        const n = counts.get(tag.id) ?? 0
        value.textContent = tr(`${n} 篇`, `${n} ${n === 1 ? 'note' : 'notes'}`)
        row.append(dot, label, value, icon('chevron-right', 18))
        row.onclick = () => void open(row.title, { id: tag.id })
        rows.append(row)
      }
      content.append(rows)
    }
    if (!content.childElementCount) {
      const empty = document.createElement('p')
      empty.className = 'tags-empty'
      empty.textContent = query
        ? tr(`未找到名称包含“${search.value.trim()}”的标签。`, `No tags matching “${search.value.trim()}”.`)
        : tr('暂无标签。可在下方新建，或在编辑笔记时添加。', 'No tags yet. Create one below or add one while editing a note.')
      content.append(empty)
    }
    const focused = list.querySelector<HTMLElement>('[data-tag]:focus')?.dataset.tag
    list.replaceChildren(content)
    if (focused) list.querySelector<HTMLElement>(`[data-tag="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }

  function translate() {
    byId('tagHeading').textContent = tr('标签管理', 'Manage tags')
    search.placeholder = tr('搜索标签', 'Search tags')
    search.setAttribute('aria-label', search.placeholder)
    byId('createTag').querySelector('span')!.textContent = tr('新建标签', 'New tag')
    byId('createGroup').querySelector('span')!.textContent = tr('新建分组', 'New group')
    draw()
  }
  search.oninput = draw
  byId('createTag').onclick = () => void open(tr('新建标签', 'New tag'), { name: tagName(search.value) })
  byId('createGroup').onclick = () => void open(tr('新建分组', 'New group'), { group: '' })
  return { translate, sync(next: Catalog) { catalog = next; draw() } }
}
