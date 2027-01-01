import { Notebook } from './notes'
import { updateCapacityInfo } from './capacity'
import { createTagManager } from './manager'

const book = new Notebook(nt.storage)
const manager = createTagManager(book, refresh)
const byId = (id: string) => document.getElementById(id)!
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const exportAll = document.querySelector<HTMLButtonElement>('#exportAll')!
let refreshTimer: number | undefined
let exporting = false

function translate() {
  document.documentElement.lang = nt.context.language
  document.title = tr('轻记', 'Light Notes')
  byId('loadMessage').textContent = tr('无法读取笔记或标签。', 'Could not load notes or tags.')
  byId('reload').textContent = tr('重试', 'Retry')
  byId('exportLabel').textContent = tr('导出全部笔记', 'Export all notes')
  manager.translate()
  if (!byId('capacityInfo').hidden) updateCapacityInfo(book.estimateBytes())
}

async function refresh() {
  try {
    if (!await book.refresh()) return
    if (book.tagError) throw new Error('invalid_tags')
    manager.sync(book.catalog)
    updateCapacityInfo(book.estimateBytes())
    byId('capacityInfo').hidden = byId('tagManager').hidden = false
    byId('loadError').hidden = true
    exportAll.disabled = exporting
  } catch {
    byId('loadError').hidden = false
    byId('capacityInfo').hidden = byId('tagManager').hidden = true
    exportAll.disabled = true
  }
}

exportAll.onclick = async () => {
  exporting = exportAll.disabled = true
  try {
    if (!await manager.flush()) return
    await nt.ui.dialog('export', { title: tr('导出全部笔记', 'Export all notes') })
  } catch {
    await nt.ui.toast(tr('无法打开导出窗口，请稍后重试。', 'Could not open export. Try again.'))
  } finally {
    exporting = false
    exportAll.disabled = !byId('loadError').hidden
  }
}
byId('reload').onclick = refresh
nt.on('context', () => {
  if (nt.context.language !== document.documentElement.lang) translate()
})
nt.on('data', () => {
  clearTimeout(refreshTimer)
  refreshTimer = window.setTimeout(refresh, 250)
})
translate()
void refresh()
