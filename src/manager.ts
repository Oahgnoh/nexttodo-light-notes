import { tagGroups, tagIndex, tagName, type Catalog, type Tag } from './tags'
import type { Notebook } from './notes'
import { icon, paintTag, tagDisclosure } from './tag-ui'
import './manager.css'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const byId = (id: string) => document.getElementById(id)!

export function createTagManager(book: Notebook, refresh: () => Promise<void>) {
  const search = document.querySelector<HTMLInputElement>('#tagSearch')!
  const list = byId('tagList')
  const notice = byId('tagError')
  let catalog = book.catalog
  let busy = false
  const collapsed = new Set<string>()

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
    search.parentElement!.hidden = items.length <= 12 && !items.some(tag => tag.parentId)
    if (search.parentElement!.hidden) search.value = ''
    const query = tagName(search.value)
    const counts = tagIndex(items, book.saved.values()).counts
    const content = document.createDocumentFragment()
    function editRow(tag: Tag, childCount = 0) {
      const row = document.createElement('button')
      row.className = 'tags-row'
      row.dataset.tag = tag.id
      row.title = tag.name
      row.setAttribute('aria-haspopup', 'dialog')
      const label = document.createElement('span')
      label.className = 'tag-name'
      label.textContent = row.title
      const value = document.createElement('span')
      value.className = 'tags-count'
      const n = counts.get(tag.id) ?? 0
      value.textContent = tr(`${n} 篇`, `${n} ${n === 1 ? 'note' : 'notes'}`)
      if (childCount) {
        const caption = document.createElement('span')
        caption.className = 'tags-caption'
        const sub = document.createElement('span')
        sub.textContent = query ? tr('父标签', 'Parent tag')
          : tr(`${childCount} 个子标签`, `${childCount} ${childCount === 1 ? 'subtag' : 'subtags'}`)
        caption.append(label, sub)
        row.append(caption)
        value.title = tr('含子标签，按笔记去重', 'Includes subtags, counting each note once')
      } else {
        const dot = document.createElement('span')
        dot.className = 'tag-dot'
        paintTag(dot, tag.color)
        row.append(dot, label)
      }
      row.append(value, icon('chevron-right', 18))
      row.onclick = () => void open(tr('编辑标签', 'Edit tag'), { id: tag.id })
      return row
    }
    for (const { tag, children } of tagGroups(items, query)) {
      const row = editRow(tag, children.length)
      if (!children.length) { content.append(row); continue }
      const group = document.createElement('section')
      group.className = 'tags-group'
      paintTag(group, tag.color)
      const header = document.createElement('div')
      header.className = 'tags-group-head'
      const body = document.createElement('div')
      body.className = 'tags-children'
      body.append(...children.map(child => editRow(child)))
      const add = document.createElement('button')
      add.className = 'tags-row tags-add-child'
      add.setAttribute('aria-haspopup', 'dialog')
      add.append(icon('plus', 16), tr('添加子标签', 'Add subtag'))
      add.onclick = () => void open(tr('新建子标签', 'New subtag'), { parentId: tag.id })
      body.append(add)
      const { expand, panel } = tagDisclosure(tag, body, query ? new Set() : collapsed)
      header.append(expand, row)
      group.append(header, panel)
      content.append(group)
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
    byId('tagScope').textContent = tr('笔记标签仅用于轻记。点标签可设置父标签，父标签篇数包含子标签，同一篇只计一次。', 'Note tags are only used in Light Notes. Tap a tag to set its parent. Parent totals include subtags and count each note once.')
    search.placeholder = tr('搜索标签', 'Search tags')
    search.setAttribute('aria-label', search.placeholder)
    byId('createTag').querySelector('span')!.textContent = tr('新建标签', 'New tag')
    draw()
  }
  search.oninput = draw
  byId('createTag').onclick = () => void open(tr('新建标签', 'New tag'), { name: tagName(search.value) })
  return { translate, sync(next: Catalog) { catalog = next; draw() } }
}
