import { assignGroup, colors, deleteTags, groupedTags, isCustomColor, nameKey, nameLimit, readCatalog, saveCatalog, tagName, tagTitle, type Catalog, type Color, type Preset, type Tag } from './tags'
import { icon, paintTag } from './tag-ui'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const form = byId('tagForm')
const input = byId<HTMLInputElement>('tagName')
const group = byId<HTMLSelectElement>('tagGroup')
const remove = byId<HTMLButtonElement>('deleteTag')
const sample = byId('tagSample')
const picker = byId<HTMLInputElement>('customPicker')
const hex = byId<HTMLInputElement>('customHex')
const notice = byId('tagError')
const args = (nt.context.args ?? {}) as { id?: string; name?: string; group?: string }
const grouping = typeof args.group === 'string'
const existing = !!(args.id || args.group)
const labels: Record<Preset | 'default' | 'custom', [string, string]> = {
  default: ['默认', 'Default'], red: ['红', 'Red'], orange: ['橙', 'Orange'], amber: ['琥珀', 'Amber'],
  yellow: ['黄', 'Yellow'], lime: ['草绿', 'Lime'], green: ['绿', 'Green'], teal: ['青绿', 'Teal'],
  cyan: ['青', 'Cyan'], blue: ['蓝', 'Blue'], indigo: ['靛蓝', 'Indigo'], purple: ['紫', 'Purple'],
  pink: ['粉', 'Pink'], brown: ['棕', 'Brown'], gray: ['灰', 'Gray'], custom: ['自定义', 'Custom'],
}
const selected = new Set<string>()
let color: Color = 'default'

function error(message: string) {
  notice.textContent = message
  notice.hidden = false
}
function preview() {
  sample.firstElementChild!.textContent = tagName(input.value) || tr('标签', 'Tag')
  paintTag(sample, color)
}
function choose(next: Color) {
  color = next
  const custom = isCustomColor(color)
  byId('customField').hidden = !custom
  if (custom) picker.value = hex.value = color
  for (const button of form.querySelectorAll<HTMLElement>('.tags-swatch')) {
    const on = button.dataset.choice === (custom ? 'custom' : color)
    button.setAttribute('aria-pressed', String(on))
    if (button.dataset.choice === 'custom') {
      if (on) paintTag(button, color)
      else button.dataset.color = 'custom'
    }
  }
  notice.hidden = true
  preview()
}

function palette() {
  const choices = form.querySelector('.tags-colors')!
  for (const value of ['default', ...colors, 'custom'] as const) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tags-swatch'
    button.dataset.choice = value
    if (value !== 'custom') paintTag(button, value)
    const circle = document.createElement('span')
    circle.append(icon('check', 16))
    button.append(circle)
    button.onclick = () => {
      if (value !== 'custom') return choose(value)
      if (!hex.value) {
        // Start a custom colour at the actual theme colour, not a fixed palette.
        const rgb = getComputedStyle(sample).color.match(/\d+/g)?.slice(0, 3)
        if (rgb?.length === 3) picker.value = '#' + rgb.map(s => Number(s).toString(16).padStart(2, '0')).join('')
      }
      if (isCustomColor(picker.value)) choose(picker.value)
    }
    choices.append(button)
  }
  picker.oninput = () => { if (isCustomColor(picker.value)) choose(picker.value) }
  hex.oninput = () => {
    const value = hex.value.startsWith('#') ? hex.value : '#' + hex.value
    if (isCustomColor(value)) choose(value)
  }
  choose(color)
}

function members(tags: Tag[]) {
  const list = form.querySelector('#groupMembers .tags-list')!
  for (const tag of tags) {
    const row = document.createElement('label')
    row.className = 'tags-row'
    const dot = document.createElement('span')
    dot.className = 'tag-dot'
    paintTag(dot, tag.color)
    const name = document.createElement('span')
    name.className = 'tag-name'
    name.textContent = tagTitle(tag.name)
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.checked = tag.group === args.group
    if (check.checked) selected.add(tag.id)
    check.onchange = () => {
      if (check.checked) selected.add(tag.id)
      else selected.delete(tag.id)
    }
    row.append(dot, name, check)
    list.append(row)
  }
}

function translate() {
  document.documentElement.lang = nt.context.language
  byId('nameLabel').textContent = grouping ? tr('分组名', 'Group name') : tr('名称', 'Name')
  byId('groupLabel').textContent = tr('分组', 'Group')
  byId('colorLabel').textContent = tr('颜色', 'Color')
  byId('membersLabel').textContent = tr('包含的标签', 'Tags in group')
  byId('cancelTag').textContent = tr('取消', 'Cancel')
  byId('saveTag').textContent = existing ? tr('保存', 'Save') : tr('新建', 'Create')
  remove.textContent = grouping ? tr('删除分组', 'Delete group') : tr('删除标签', 'Delete tag')
  if (group.options.length) group.options[0].text = tr('未分组', 'Ungrouped')
  for (const button of form.querySelectorAll<HTMLElement>('.tags-swatch')) {
    button.title = tr(...labels[button.dataset.choice as keyof typeof labels])
    button.setAttribute('aria-label', button.title)
  }
  picker.setAttribute('aria-label', tr('自定义颜色', 'Custom color'))
  hex.setAttribute('aria-label', tr('十六进制颜色', 'Hex color'))
  preview()
}

function init(catalog: Catalog) {
  const original = catalog.items.find(t => t.id === args.id)
  const groups = groupedTags(catalog.items)
  if ((args.id && !original) || (args.group && !groups.has(args.group))) {
    error(tr('标签已变更，请关闭后重新打开。', 'Tags changed. Close and reopen.'))
    return
  }
  input.maxLength = nameLimit
  input.value = (args.group ?? original?.name ?? args.name ?? '').slice(0, nameLimit)
  remove.hidden = !existing
  if (grouping) {
    byId('groupMembers').hidden = false
    members([...groups.values()].flat())
  } else {
    group.add(new Option('', ''))
    for (const name of groups.keys()) if (name) group.add(new Option(name, name))
    group.value = original?.group ?? ''
    byId('groupField').hidden = group.options.length === 1
    byId('colorField').hidden = false
    color = original?.color ?? 'default'
    palette()
  }
  translate()
  nt.on('context', translate)
  form.hidden = false
  if (!existing) input.focus()
  form.oninput = () => { notice.hidden = true; preview() }
  byId('cancelTag').onclick = () => void nt.ui.close()
  const oldMembers = new Set(groups.get(args.group || '')?.map(t => t.id))

  async function commit(next: Catalog, result: string | boolean) {
    if (form.inert) return
    form.inert = true
    form.setAttribute('aria-busy', 'true')
    try {
      await saveCatalog(nt.storage, catalog, next)
    } catch (e) {
      form.inert = false
      form.removeAttribute('aria-busy')
      error(e instanceof Error && e.message === 'tag_conflict'
        ? tr('标签已在别处更新，请关闭后重新打开。', 'Tags changed elsewhere. Close and reopen.')
        : tr('无法保存，请检查存储空间后重试。', 'Could not save. Check storage and try again.'))
      return
    }
    try { await nt.ui.close(result) }
    catch { error(tr('已保存，请关闭此窗口。', 'Saved. Close this window.')) }
  }

  form.onkeydown = e => {
    if (e.key !== 'Enter' || e.isComposing || (e.target !== input && e.target !== hex)) return
    e.preventDefault()
    save()
  }
  byId('saveTag').onclick = save
  function save() {
    const name = grouping || input.value === original?.name ? input.value.trim() : tagName(input.value)
    if (!name) { input.focus(); return error(tr('请输入名称。', 'Enter a name.')) }
    if (grouping) {
      if (!selected.size) return error(tr('请至少选择一个标签。', 'Choose at least one tag.'))
      if ([...groups.keys()].some(g => g !== args.group && nameKey(g) === nameKey(name))) {
        return error(tr('该分组已存在。', 'This group already exists.'))
      }
      const base = args.group ? assignGroup(catalog, oldMembers, '') : catalog
      void commit(assignGroup(base, selected, name), name)
      return
    }
    if (catalog.items.some(t => t.id !== args.id && nameKey(t.name) === nameKey(name))) {
      return error(tr('该标签已存在。', 'This tag already exists.'))
    }
    if (isCustomColor(color) && !isCustomColor(hex.value)) return error(tr('请输入六位十六进制颜色。', 'Enter a six-digit hex color.'))
    const tag: Tag = { id: original?.id ?? nt.id(), name, color, ...(group.value ? { group: group.value } : {}) }
    const items = original ? catalog.items.map(t => t === original ? tag : t) : [...catalog.items, tag]
    void commit({ ...catalog, items }, group.value || true)
  }
  remove.onclick = async () => {
    const prompt = grouping
      ? tr(`删除分组“${args.group}”？其中的标签将移到“未分组”，标签本身不会删除。`, `Delete group “${args.group}”? Its tags will become ungrouped, not deleted.`)
      : tr(`删除“${tagTitle(original!.name)}”？将从所有笔记移除此标签，不会删除笔记。`, `Remove “${tagTitle(original!.name)}” from all notes? Notes will not be deleted.`)
    if (!await nt.ui.confirm(prompt)) return
    void commit(grouping ? assignGroup(catalog, oldMembers, '') : deleteTags(catalog, new Set([original!.id])), true)
  }
}

void readCatalog(nt.storage).then(init).catch(() => error(tr('无法读取标签，请关闭后重试。', 'Could not load tags. Close and retry.')))
