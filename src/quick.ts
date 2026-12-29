import { quickNote } from './notes'

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const title = byId<HTMLInputElement>('quickTitle')
const body = byId<HTMLTextAreaElement>('quickBody')
const save = byId<HTMLButtonElement>('saveNote')
const copy = byId<HTMLButtonElement>('copyNote')
const manual = byId('manualCopy')
const fallback = byId<HTMLTextAreaElement>('fallback')
const status = byId('quickStatus')
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const setText = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text }
let saving = false
let closing = false
let failed = false
let id: string | undefined

function translate() {
  document.documentElement.lang = nt.context.language
  document.title = tr('快速记笔记', 'Quick note')
  setText(byId('titleLabel'), tr('标题（可选）', 'Title (optional)'))
  setText(byId('bodyLabel'), tr('正文', 'Body'))
  setText(byId('manualLabel'), tr('无法自动复制，请从下方手动复制。', 'Automatic copy is unavailable. Copy the text below.'))
  title.placeholder = tr('可以留空', 'Optional')
  body.placeholder = tr('写点什么… 支持 Markdown', 'Start writing… Markdown supported')
  if (!failed && !saving && !closing) setText(status, '')
  updateButtons()
}

function updateButtons() {
  save.disabled = saving || closing || !(title.value.trim() || body.value.trim())
  setText(save, failed ? tr('重试保存', 'Retry save') : tr('保存', 'Save'))
  copy.hidden = !failed
  copy.disabled = saving
  setText(copy, failed ? tr('复制内容', 'Copy text') : tr('已保存', 'Saved'))
}

async function submit() {
  if (saving || closing) return
  const next = quickNote(id ??= nt.id(), title.value, body.value)
  if (!next) return
  saving = true
  failed = false
  manual.hidden = true
  status.removeAttribute('data-state')
  setText(status, tr('正在保存…', 'Saving…'))
  updateButtons()
  let latest = next
  try {
    do {
      await nt.storage.set('note:' + latest.id, latest)
      // The fields stay editable. Write any text typed during the request as
      // the next version of the same note, never as a duplicate.
      const current = quickNote(latest.id, title.value, body.value)
      if (!current || (current.title === latest.title && current.body === latest.body)) break
      latest = current
    } while (true)
  } catch (e) {
    saving = false
    failed = true
    const code = (e as { code?: string })?.code
    status.dataset.state = 'error'
    setText(status, code === 'too_fast'
      ? tr('保存过于频繁，请稍等片刻后重试。', 'Too many saves. Wait a moment, then retry.')
      : tr('保存失败，请检查存储空间后重试。', 'Could not save. Check your storage and try again.'))
    updateButtons()
    return
  }
  saving = false
  closing = true
  status.dataset.state = 'saved'
  setText(status, tr('已保存', 'Saved'))
  updateButtons()
  void nt.ui.toast(tr('已记下', 'Note saved'))
  try {
    await nt.ui.close()
  } catch {
    closing = false
    setText(status, tr('已保存，可以关闭窗口。', 'Saved. You can close this window.'))
    updateButtons()
  }
}

save.addEventListener('click', () => void submit())
title.addEventListener('input', () => {
  if (failed) { failed = false; status.removeAttribute('data-state'); setText(status, '') }
  updateButtons()
})
body.addEventListener('input', () => {
  if (failed) { failed = false; status.removeAttribute('data-state'); setText(status, '') }
  updateButtons()
})
document.addEventListener('keydown', e => {
  if (e.isComposing || e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
  e.preventDefault()
  void submit()
})
copy.addEventListener('click', async () => {
  if (saving) return
  const text = quickNote(id ?? nt.id(), title.value, body.value)
  if (!text) return
  try {
    await nt.device.copy(`${text.title ? `# ${text.title}\n\n` : ''}${text.body}`)
    setText(copy, tr('已复制', 'Copied'))
  } catch {
    manual.hidden = false
    setText(status, tr('请在下方手动复制。', 'Copy the text below.'))
    fallback.value = text.body
    fallback.focus()
    fallback.select()
  }
})
nt.on('context', translate)
translate()
body.focus({ preventScroll: true })
void nt.ui.showKeyboard()
