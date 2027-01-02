import { filterLayout, minFilterPadding } from './filters'
import { icon, tagPill } from './tag-ui'
import type { Color, Tag } from './tags'

type Choice = { id?: string; name: string; color: Color; children?: Tag[] }
const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const label = (el: HTMLElement, text: string) => {
  el.title = text
  el.setAttribute('aria-label', text)
}

/** Each level owns its overflow menu, but shares the same active filter. */
export function createFilterBar(bar: HTMLElement, select: (id?: string) => void,
  canOpen: () => boolean, setOpen: (open: boolean) => void) {
  const more = bar.querySelector<HTMLButtonElement>('.tag-filter-more')!
  const menu = document.getElementById(more.getAttribute('aria-controls')!) as HTMLDialogElement
  const overflow = menu.querySelector<HTMLElement>('.tag-filter-options')!
  const pinSubtag = bar.id === 'childFilters'
  let signature = ''
  let chips: HTMLElement[] = []
  const options = new Map<HTMLElement, Choice>()
  const branches = new Map<HTMLElement, HTMLElement>()

  function chipFor(choice: Choice) {
    const { id, name, color } = choice
    const chip = tagPill({ id: id ?? '__all__', name, color }, () => {
      menu.close()
      select(id)
    })
    chip.dataset.filterId = id ?? '__all__'
    options.set(chip, choice)
    if (choice.children?.length) {
      chip.append(icon('chevron-down', 13))
      const branch = document.createElement('div')
      branch.className = 'tag-filter-branch'
      const children = document.createElement('div')
      children.className = 'tag-filter-children'
      children.append(...choice.children.map(chipFor))
      branch.append(children)
      branches.set(chip, branch)
    }
    return chip
  }

  function show(name: string, choices: Choice[], selected: string | undefined, counts: Map<string, number>, total: number) {
    bar.hidden = !choices.length
    if (bar.hidden) {
      menu.close()
      if (chips.length) {
        signature = ''
        chips = []
        options.clear()
        branches.clear()
        bar.replaceChildren(more)
        overflow.replaceChildren()
      }
      return
    }
    bar.setAttribute('aria-label', name)
    menu.setAttribute('aria-label', name)
    // Text searches and filter changes must not replace buttons or steal focus.
    const next = JSON.stringify(choices)
    const changed = signature !== next
    if (changed) {
      signature = next
      options.clear()
      branches.clear()
      chips = choices.map(chipFor)
      bar.replaceChildren(...chips, more)
      overflow.replaceChildren()
    }
    for (const [chip, choice] of options) {
      const { id, name, children } = choice
      const n = id === undefined ? total : counts.get(id)!
      const count = tr(`${n} 篇笔记`, `${n} ${n === 1 ? 'note' : 'notes'}`)
      const text = `${name} · ${count}` + (children?.length ? tr('（含子标签）', ' (including subtags)') : '')
      if (chip.title !== text) label(chip, text)
      chip.toggleAttribute('data-path', !!children?.some(child => child.id === selected))
      const pressed = String(id === selected)
      if (chip.getAttribute('aria-pressed') !== pressed) chip.setAttribute('aria-pressed', pressed)
    }
    if (changed || (pinSubtag && overflow.querySelector('[aria-pressed="true"]'))) fit()
    else updateTrigger()
  }

  function updateTrigger() {
    const count = overflow.querySelectorAll('button').length
    more.hidden = !count
    if (!count) { menu.close(); return }
    const active = overflow.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    more.toggleAttribute('data-active', !!active)
    const text = tr(`更多标签，${count} 个`, `More tags, ${count}`)
    label(more, active ? tr(`${text}，当前：${active.textContent}`, `${text}, selected: ${active.textContent}`) : text)
  }

  function fit() {
    if (!bar.clientWidth || !chips.length) { menu.close(); return }
    const focused = document.activeElement
    const fromMenu = overflow.contains(focused)
    // Measure only this level at minimum padding. A root that overflows carries
    // its children into the menu, where each can be selected directly.
    for (const chip of chips) if (overflow.contains(chip)) bar.insertBefore(chip, more)
    overflow.replaceChildren()
    more.hidden = false
    bar.style.setProperty('--filter-pad', `${minFilterPadding}px`)
    const available = bar.getBoundingClientRect().width
    const triggerWidth = more.getBoundingClientRect().width
    const widths = chips.map(chip => chip.getBoundingClientRect().width)
    let layout = filterLayout(available, widths, triggerWidth)
    // Keep a selected subtag visible even when selected from a card or a menu.
    // Do not disturb positions on ordinary switches between visible choices.
    if (pinSubtag) {
      const active = chips.findIndex(chip => chip.getAttribute('aria-pressed') === 'true')
      if (active > 1 && active >= layout.count) {
        chips.splice(1, 0, ...chips.splice(active, 1))
        widths.splice(1, 0, ...widths.splice(active, 1))
        bar.insertBefore(chips[1], chips[2])
        layout = filterLayout(available, widths, triggerWidth)
      }
    }
    const { count, padding, gap } = layout
    bar.style.setProperty('--filter-pad', `${padding}px`)
    bar.style.columnGap = `${gap}px`
    for (const chip of chips.slice(count)) {
      const branch = branches.get(chip)
      if (branch) {
        branch.prepend(chip)
        overflow.append(branch)
      } else overflow.append(chip)
    }
    updateTrigger()
    if (menu.open) {
      position()
      const target = focused instanceof HTMLButtonElement && overflow.contains(focused) ? focused : overflow.querySelector('button')
      target?.focus()
    } else if (overflow.contains(focused)) more.focus({ preventScroll: true })
    else if (fromMenu && focused instanceof HTMLButtonElement) focused.focus({ preventScroll: true })
  }

  function position() {
    if (!menu.open) return
    const vv = window.visualViewport
    const left = vv?.offsetLeft ?? 0, top = vv?.offsetTop ?? 0
    const width = vv?.width ?? innerWidth, height = vv?.height ?? innerHeight
    const r = more.getBoundingClientRect()
    const spaceBelow = top + height - r.bottom - 14, spaceAbove = r.top - top - 14
    menu.style.maxHeight = `${Math.min(440, height - 16, Math.max(120, spaceBelow, spaceAbove))}px`
    const w = menu.offsetWidth, h = menu.offsetHeight
    const below = h <= spaceBelow || spaceBelow >= spaceAbove
    menu.style.left = `${Math.max(left + 8, Math.min(r.right - w, left + width - w - 8))}px`
    menu.style.top = `${Math.max(top + 8, Math.min(below ? r.bottom + 6 : r.top - h - 6, top + height - h - 8))}px`
    menu.style.transformOrigin = `right ${below ? 'top' : 'bottom'}`
  }

  menu.onkeydown = e => {
    const buttons = Array.from(overflow.querySelectorAll('button'))
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const last = buttons.length - 1
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % buttons.length
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i + last) % buttons.length
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1
    if (next < 0) return
    e.preventDefault()
    buttons[next].focus()
  }
  menu.onclick = e => { if (e.target === menu) menu.close() }
  more.onclick = () => {
    if (!canOpen() || more.hidden) return
    setOpen(true)
    const off = nt.ui.onBack(() => menu.close())
    menu.onclose = () => {
      more.setAttribute('aria-expanded', 'false')
      off()
      window.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('resize', position)
      window.visualViewport?.removeEventListener('scroll', position)
      setOpen(false)
      if (!more.hidden && !bar.hidden) more.focus({ preventScroll: true })
    }
    menu.showModal()
    position()
    more.setAttribute('aria-expanded', 'true')
    window.addEventListener('resize', position)
    window.visualViewport?.addEventListener('resize', position)
    window.visualViewport?.addEventListener('scroll', position)
    overflow.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
  }
  new ResizeObserver(fit).observe(bar)
  document.fonts.addEventListener('loadingdone', fit)
  return show
}
