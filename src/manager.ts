import { nameKey, tagIndex, tagName, type Catalog } from './tags'
import type { Notebook } from './notes'
import { icon, paintTag } from './tag-ui'
import './manager.css'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const byId = (id: string) => document.getElementById(id)!

export function createTagManager(book: Notebook, refresh: () => Promise<void>) {
  const search = document.querySelector<HTMLInputElement>('#tagSearch')!
  const list = byId('tagList')
  const notice = byId('tagError')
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
        await refresh()
      }
    } catch {
      notice.textContent = tr('无法打开标签设置，请重试。', 'Could not open tag settings. Try again.')
      notice.hidden = false
    } finally { busy = false }
  }

  function draw() {
    const { items } = catalog
    search.parentElement!.hidden = items.length <= 12
    if (items.length <= 12) search.value = ''
    const query = nameKey(tagName(search.value))
    const counts = tagIndex(items, book.saved.values()).counts
    const content = document.createDocumentFragment()
    for (const tag of items) {
      if (query && !nameKey(tag.name).includes(query)) continue
      const row = document.createElement('button')
      row.className = 'tags-row'
      row.dataset.tag = tag.id
      row.title = tag.name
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
      row.onclick = () => void open(tr('编辑标签', 'Edit tag'), { id: tag.id })
      content.append(row)
    }
    if (!content.childElementCount) {
      const empty = document.createElement('p')
      empty.className = 'tags-empty'
      empty.textContent = query
        ? tr(`未找到名称包含“${search.value.trim()}”的标签。`, `No tags matching “${search.value.trim()}”.`)
        : tr('暂无标签。点「新建标签」，或在编辑笔记时添加。', 'No tags yet. Choose New tag or add one while editing a note.')
      content.append(empty)
    }
    const focused = list.querySelector<HTMLElement>('[data-tag]:focus')?.dataset.tag
    list.replaceChildren(content)
    if (focused) list.querySelector<HTMLElement>(`[data-tag="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }

  function translate() {
    byId('tagHeading').textContent = tr('笔记标签管理', 'Manage note tags')
    byId('tagScope').textContent = tr('笔记标签仅用于轻记', 'Note tags are only used in Light Notes.')
    search.placeholder = tr('搜索标签', 'Search tags')
    search.setAttribute('aria-label', search.placeholder)
    byId('createTag').querySelector('span')!.textContent = tr('新建标签', 'New tag')
    draw()
  }
  search.oninput = draw
  byId('createTag').onclick = () => void open(tr('新建标签', 'New tag'), { name: tagName(search.value) })
  return { translate, sync(next: Catalog) { catalog = next; draw() } }
}
