/** In-plugin top-layer confirmation, centered in the visible mobile viewport. */
export async function confirmDialog(message: string): Promise<boolean> {
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
  // Closing the keyboard restores the visual viewport before the confirmation animates in.
  previous?.blur()

  const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
  const dialog = document.createElement('dialog')
  dialog.className = 'nt-confirm'
  dialog.setAttribute('role', 'alertdialog')
  const title = document.createElement('h3')
  title.textContent = tr('轻记', 'Notes')
  dialog.setAttribute('aria-label', title.textContent)
  const body = document.createElement('p')
  body.textContent = message
  const actions = document.createElement('div')
  actions.className = 'nt-confirm-actions'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.textContent = tr('取消', 'Cancel')
  cancel.autofocus = true
  const ok = document.createElement('button')
  ok.type = 'button'
  ok.textContent = tr('确定', 'OK')
  actions.append(cancel, ok)
  const panel = document.createElement('div')
  panel.className = 'nt-confirm-panel'
  panel.append(title, body, actions)
  dialog.append(panel)

  cancel.onclick = () => dialog.close('cancel')
  ok.onclick = () => dialog.close('ok')
  let pressedOnBackdrop = false
  dialog.onpointerdown = e => { pressedOnBackdrop = e.target === dialog }
  dialog.onclick = e => {
    if (e.target === dialog && pressedOnBackdrop) dialog.close('cancel')
    pressedOnBackdrop = false
  }
  const off = nt.ui.onBack(() => dialog.close('cancel'))
  document.body.append(dialog)
  try {
    dialog.showModal()
    return await new Promise<boolean>(resolve => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true })
    })
  } finally {
    off()
    dialog.remove()
    if (previous?.isConnected) previous.focus({ preventScroll: true })
  }
}
