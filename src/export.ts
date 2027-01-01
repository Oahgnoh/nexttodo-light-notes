import { Notebook, exportEntries, mergedExport, zipEntries } from './notes'
import './export.css'

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const lead = byId('exportLead')
const actions = byId('exportActions')
const saveZip = byId<HTMLButtonElement>('saveZip')
const copyBackup = byId<HTMLButtonElement>('copyBackup')
const retry = byId<HTMLButtonElement>('retry')
const status = byId('exportStatus')
const manual = byId('manual')
const manualLabel = byId('manualLabel')
const backupFallback = byId<HTMLTextAreaElement>('backupFallback')
const copyRecovery = byId<HTMLButtonElement>('copyRecovery')

let busy = false
let merged = ''
let recovery = ''

const manualCopy = () => tr('无法自动复制，请从文本框中手动复制。', 'Automatic copy unavailable. Copy the text manually.')
function feedback(text: string, state = '') {
  status.dataset.state = state
  status.textContent = text
}
function setControls() {
  saveZip.disabled = busy
  copyBackup.disabled = busy
  copyRecovery.disabled = busy
  retry.disabled = busy
}
async function copyText(text: string) {
  if (text.length > 200000 || (text.length > 100000 && [...text].length > 100000)) return false
  try { await nt.device.copy(text); return true } catch { return false }
}
function showManual(label: string, text: string) {
  manualLabel.textContent = label
  backupFallback.value = text
  manual.hidden = false
  backupFallback.focus()
  backupFallback.select()
}

function showRecovery(text: string) {
  recovery = text
  lead.textContent = tr('无法确认删除结果，请先复制下方内容。', 'Could not verify deletion. Copy the text below to keep it.')
  actions.hidden = true
  retry.hidden = true
  copyRecovery.hidden = false
  showManual(tr('笔记内容', 'Note text'), text)
  feedback('')
}

async function loadExport() {
  retry.hidden = true
  actions.hidden = true
  feedback(tr('正在准备备份…', 'Preparing backup…'))
  try {
    const reader = new Notebook(nt.storage)
    if (!await reader.refresh()) throw new Error('storage_changed')
    const notes = await reader.snapshot()
    merged = mergedExport(notes, reader.catalog)
    const blob = zipEntries(exportEntries(notes, reader.catalog))
    const canSave = typeof nt.files?.save === 'function'
    lead.textContent = tr(`共 ${notes.length} 篇笔记。`, `${notes.length} note${notes.length === 1 ? '' : 's'}.`)
    saveZip.hidden = !canSave
    actions.hidden = false
    feedback(canSave
      ? tr('ZIP 内每篇笔记单独保存为 Markdown 文件。', 'The ZIP includes a Markdown file for each note.')
      : tr('此设备请复制合并 Markdown。', 'Copy merged Markdown on this device.'))
    saveZip.onclick = async () => {
      if (busy) return
      busy = true
      setControls()
      feedback(tr('正在保存…', 'Saving…'))
      try {
        // The host needs a fresh user gesture. Cancellation can also resolve normally.
        await nt.files.save(blob, 'light-notes-backup.zip')
        feedback(tr('已发起保存，请检查目标位置。', 'Save requested. Check the destination.'), 'saved')
      } catch {
        feedback(tr('保存失败，请重试或复制合并 Markdown。', 'Save failed. Retry or copy merged Markdown.'), 'error')
      } finally {
        busy = false
        setControls()
      }
    }
    copyBackup.onclick = async () => {
      if (busy) return
      busy = true
      setControls()
      const copied = await copyText(merged)
      busy = false
      setControls()
      if (copied) feedback(tr('合并 Markdown 已复制', 'Merged Markdown copied'), 'saved')
      else {
        feedback(manualCopy(), 'error')
        showManual(tr('合并 Markdown', 'Merged Markdown'), merged)
      }
    }
  } catch {
    lead.textContent = tr('备份读取失败，未生成文件。请稍后重试。', 'Backup read failed; no file was generated. Try again.')
    feedback('', 'error')
    retry.hidden = false
  }
}

byId('zipLabel').textContent = tr('保存 ZIP', 'Save ZIP')
byId('copyLabel').textContent = tr('复制合并 Markdown', 'Copy merged Markdown')
byId('copyRecoveryLabel').textContent = tr('复制内容', 'Copy text')
retry.textContent = tr('重试', 'Retry')
retry.onclick = () => {
  if (busy) return
  lead.textContent = ''
  void loadExport()
}
copyRecovery.onclick = async () => {
  if (busy) return
  busy = true
  setControls()
  const copied = await copyText(recovery)
  busy = false
  setControls()
  if (copied) feedback(tr('内容已复制，请粘贴到安全的位置。', 'Text copied. Paste it somewhere safe.'), 'saved')
  else {
    feedback(manualCopy(), 'error')
    backupFallback.focus()
    backupFallback.select()
  }
}

const args = (nt.context.args ?? {}) as { recovery?: unknown; recoveryKey?: unknown }
if (typeof args.recovery === 'string') showRecovery(args.recovery)
else if (typeof args.recoveryKey === 'string') {
  void (async () => {
    try {
      const text = await nt.storage.get(args.recoveryKey as string)
      if (typeof text !== 'string') throw new Error('invalid_recovery')
      showRecovery(text)
    } catch {
      lead.textContent = tr('未能读取需要保留的内容，请返回重试。', 'Could not read the text to keep. Go back and try again.')
      feedback('', 'error')
    }
  })()
} else void loadExport()
