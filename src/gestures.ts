/** Touch long-press and the browser's contextmenu can arrive for the same gesture. */
export function noteGestures(
  list: HTMLElement,
  open: (id: string) => void,
  menu: (id: string, row: HTMLElement) => void,
) {
  const target = (e: Event) => e.target instanceof Element && !e.target.closest('.tag-pill')
    ? e.target.closest<HTMLElement>('nt-row[data-note]') : null
  let hold: { pointer: number; x: number; y: number; timer: number } | undefined
  let consumed = false

  function cancel() {
    if (!hold) return
    clearTimeout(hold.timer)
    hold = undefined
  }
  function moved() {
    if (hold) consumed = true
    cancel()
  }
  function show(row: HTMLElement) {
    cancel()
    if (consumed || !list.contains(row) || !row.getClientRects().length) return
    consumed = true
    menu(row.dataset.note!, row)
  }

  document.addEventListener('pointerdown', e => {
    if (!e.isPrimary) { moved(); return }
    cancel()
    consumed = false
    const row = target(e)
    if (!row || e.button !== 0 || e.pointerType === 'mouse') return
    hold = { pointer: e.pointerId, x: e.clientX, y: e.clientY, timer: window.setTimeout(() => show(row), 460) }
  }, true)
  document.addEventListener('pointermove', e => {
    if (hold?.pointer === e.pointerId && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) moved()
  }, { passive: true })
  document.addEventListener('pointerup', e => { if (hold?.pointer === e.pointerId) cancel() })
  document.addEventListener('pointercancel', moved)
  list.addEventListener('scroll', moved, { passive: true })
  window.addEventListener('blur', moved)
  document.addEventListener('visibilitychange', moved)
  list.addEventListener('contextmenu', e => {
    const row = target(e)
    if (!row) return
    e.preventDefault()
    show(row)
  })
  list.addEventListener('keydown', e => {
    const row = target(e)
    if (!row || e.repeat) return
    consumed = false
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault()
      show(row)
    }
  }, true)
  list.addEventListener('click', e => {
    const row = target(e)
    if (!row) return
    if (consumed) { e.preventDefault(); return }
    open(row.dataset.note!)
  })
}
