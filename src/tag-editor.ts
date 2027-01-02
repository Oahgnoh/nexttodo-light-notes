import { colors, deleteTags, isCustomColor, nameKey, nameLimit, readCatalog, saveCatalog, tagName, type Catalog, type Color, type Preset, type Tag } from './tags'
import { icon, paintTag, pickParent, tagBadge } from './tag-ui'
import { parseHex, tones, type Hex } from './color'
import { colorPicker } from './color-picker'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const form = byId('tagForm')
const input = byId<HTMLInputElement>('tagName')
const parentTag = byId<HTMLButtonElement>('parentTag')
const remove = byId<HTMLButtonElement>('deleteTag')
const sample = byId('tagSample')
const custom = byId('customField')
const notice = byId('tagError')
const args = (nt.context.args ?? {}) as { id?: string; name?: string; parentId?: string }
const choices = ['default', ...colors, 'custom'] as const
type Choice = typeof choices[number]
const labels: Record<Choice, [string, string]> = {
  default: ['默认', 'Default'], red: ['红', 'Red'], orange: ['橙', 'Orange'], amber: ['琥珀', 'Amber'],
  yellow: ['黄', 'Yellow'], lime: ['草绿', 'Lime'], green: ['绿', 'Green'], teal: ['青绿', 'Teal'],
  cyan: ['青', 'Cyan'], blue: ['蓝', 'Blue'], indigo: ['靛蓝', 'Indigo'], purple: ['紫', 'Purple'],
  pink: ['粉', 'Pink'], brown: ['棕', 'Brown'], gray: ['灰', 'Gray'], custom: ['自定义', 'Custom'],
}
// NextTodo paints swatches with the original colours, but exposes the colours
// adjusted for contrast to plugins. Keep overrides supplied by other themes.
const base: Record<Preset, Hex> = {
  red: '#f52027', orange: '#fb7c05', amber: '#f1a201', yellow: '#e5d513', lime: '#96d507', green: '#05b047', teal: '#0eb09e',
  cyan: '#03b5e4', blue: '#2071f3', indigo: '#5e44e6', purple: '#a23de4', pink: '#f43d99', brown: '#8c5c3a', gray: '#868686',
}
function preset(key: Preset): Hex {
  const root = document.documentElement
  const themed = parseHex(getComputedStyle(root).getPropertyValue(`--nt-color-${key}`))
  const scheme = root.dataset.ntScheme === 'dark' ? 'dark' : 'light'
  return themed && themed !== tones(base[key])[scheme] ? themed : base[key]
}

const buttons = new Map<Choice, HTMLButtonElement>()
const picker = colorPicker(custom, choose)
let color: Color = 'default'
let chosenColor = false

function error(message: string) {
  notice.textContent = message
  notice.hidden = false
}
function preview() {
  sample.firstElementChild!.textContent = tagName(input.value) || tr('标签', 'Tag')
  paintTag(sample, color)
}
function swatch(button: HTMLElement, hex: Hex) {
  button.style.setProperty('--swatch', hex)
  button.style.setProperty('--tick', tones(hex).tick)
}
function choose(next: Color, manual = true) {
  if (manual) chosenColor = true
  color = next
  const selected = isCustomColor(next) ? 'custom' : next
  const rainbow = buttons.get('custom')!
  if (isCustomColor(next)) swatch(rainbow, next)
  else custom.hidden = true
  rainbow.setAttribute('aria-expanded', String(!custom.hidden))
  for (const [key, button] of buttons) button.setAttribute('aria-pressed', String(key === selected))
  notice.hidden = true
  preview()
}

function palette() {
  const list = form.querySelector('.tags-colors')!
  for (const key of choices) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tags-swatch'
    button.dataset.choice = key
    const circle = document.createElement('span')
    circle.append(icon('check', 16))
    button.append(circle)
    if (key === 'custom') {
      button.setAttribute('aria-controls', custom.id)
      button.onclick = () => {
        if (isCustomColor(color)) {
          custom.hidden = !custom.hidden
          button.setAttribute('aria-expanded', String(!custom.hidden))
          return
        }
        const initial = color === 'default' ? base.blue : preset(color)
        custom.hidden = false
        picker.start(initial)
        choose(initial)
      }
    } else button.onclick = () => choose(key)
    buttons.set(key, button)
    list.append(button)
  }
  if (isCustomColor(color)) picker.start(color)
  choose(color, false)
}

function displayParent(parent?: Tag, childCount = 0) {
  parentTag.value = parent?.id ?? ''
  byId('parentValue').replaceChildren(parent ? tagBadge(parent) : childCount ? String(childCount) : tr('无父标签', 'No parent'))
}

function translate(parent: Tag | undefined, childCount: number) {
  document.documentElement.lang = nt.context.language
  byId('nameLabel').textContent = tr('名称', 'Name')
  input.placeholder = tr('输入标签名称', 'Enter a tag name')
  byId('parentLabel').textContent = childCount ? tr('子标签', 'Subtags') : tr('父标签', 'Parent tag')
  displayParent(parent, childCount)
  byId('parentHint').textContent = tr('已有子标签，不能再设置父标签。', 'A tag with subtags cannot have a parent.')
  byId('colorLabel').textContent = tr('颜色', 'Color')
  byId('cancelTag').textContent = tr('取消', 'Cancel')
  byId('saveTag').textContent = args.id ? tr('保存', 'Save') : tr('新建', 'Create')
  remove.textContent = tr('删除标签', 'Delete tag')
  for (const [key, button] of buttons) {
    button.title = tr(...labels[key])
    button.setAttribute('aria-label', button.title)
    if (key !== 'custom' && key !== 'default') swatch(button, preset(key))
  }
  picker.translate()
  preview()
}

function init(catalog: Catalog) {
  const original = catalog.items.find(t => t.id === args.id)
  const roots = catalog.items.filter(t => !t.parentId && t !== original)
  const parentId = original ? original.parentId : args.parentId
  let parent = roots.find(t => t.id === parentId)
  if ((args.id && !original) || (parentId && !parent)) {
    error(tr('标签已变更，请关闭后重新打开。', 'Tags changed. Close and reopen.'))
    return
  }
  input.maxLength = nameLimit
  input.value = (original?.name ?? args.name ?? '').slice(0, nameLimit)
  remove.hidden = !original
  const childCount = original ? catalog.items.filter(t => t.parentId === original.id).length : 0
  parentTag.hidden = !childCount && !roots.length
  parentTag.disabled = childCount > 0
  byId('parentHint').hidden = !childCount
  color = original?.color ?? parent?.color ?? 'default'
  parentTag.onclick = async () => {
    await pickParent(parentTag, roots, tag => {
      parent = tag
      displayParent(tag)
      if (original || chosenColor) return
      const inherited = tag?.color ?? 'default'
      if (isCustomColor(inherited)) picker.start(inherited)
      choose(inherited, false)
    })
    parentTag.focus({ preventScroll: true })
  }
  palette()
  translate(parent, childCount)
  nt.on('context', () => translate(parent, childCount))
  form.hidden = false
  if (!original) input.focus()
  else if (matchMedia('(pointer: fine)').matches) {
    input.focus({ preventScroll: true })
    input.select()
  }
  input.oninput = () => { notice.hidden = true; preview() }
  byId('cancelTag').onclick = () => void nt.ui.close()

  async function commit(next: Catalog) {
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
    try { await nt.ui.close(true) }
    catch { error(tr('已保存，请关闭此窗口。', 'Saved. Close this window.')) }
  }

  form.onkeydown = e => {
    // Some WebKit IMEs finish composition just before the confirming keydown.
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !(e.target instanceof HTMLInputElement)) return
    e.preventDefault()
    save()
  }
  byId('saveTag').onclick = save
  function save() {
    const name = input.value === original?.name ? input.value.trim() : tagName(input.value)
    if (!name) { input.focus(); return error(tr('请输入名称。', 'Enter a name.')) }
    if (catalog.items.some(t => t.id !== args.id && nameKey(t.name) === nameKey(name))) {
      input.focus()
      return error(tr('该标签已存在。', 'This tag already exists.'))
    }
    const tag: Tag = { id: original?.id ?? nt.id(), name, color }
    if (parent) tag.parentId = parent.id
    const items = original ? catalog.items.map(t => t === original ? tag : t) : [...catalog.items, tag]
    void commit({ ...catalog, items })
  }
  if (original) remove.onclick = async () => {
    const prompt = tr(`删除“${original.name}”？将从所有笔记移除此标签，不会删除笔记。`, `Remove “${original.name}” from all notes? Notes will not be deleted.`)
      + (childCount ? tr(`现有的 ${childCount} 个子标签将保留并变为独立标签。`, ` The ${childCount} ${childCount === 1 ? 'subtag will become a top-level tag' : 'subtags will become top-level tags'}.`) : '')
    if (await nt.ui.confirm(prompt)) void commit(deleteTags(catalog, new Set([original.id])))
  }
}

void readCatalog(nt.storage).then(init).catch(() => error(tr('无法读取标签，请关闭后重试。', 'Could not load tags. Close and retry.')))
