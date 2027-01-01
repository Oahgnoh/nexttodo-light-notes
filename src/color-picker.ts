import { fromHSV, parseHex, rgb, toHex, toHSV, type Hex, type HSV } from './color'

const tr = (zh: string, en: string) => nt.context.language === 'zh' ? zh : en
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const pureHue = (h: number) => fromHSV({ h, s: 1, v: 1 })

function slider(node: HTMLElement, line: boolean, change: (x: number, y: number) => void) {
  const thumb = node.querySelector<HTMLElement>('.color-thumb')!
  let x = 0, y = 0
  function point(e: PointerEvent) {
    const rect = node.getBoundingClientRect()
    change(clamp((e.clientX - rect.left) / rect.width), clamp((e.clientY - rect.top) / rect.height))
  }
  node.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    node.setPointerCapture(e.pointerId)
    point(e)
  }
  node.onpointermove = e => { if (node.hasPointerCapture(e.pointerId)) point(e) }
  node.onkeydown = e => {
    const step = e.shiftKey ? .1 : .01
    switch (e.key) {
      case 'ArrowLeft': change(clamp(x - step), y); break
      case 'ArrowRight': change(clamp(x + step), y); break
      case 'ArrowUp': line ? change(clamp(x + step), y) : change(x, clamp(y - step)); break
      case 'ArrowDown': line ? change(clamp(x - step), y) : change(x, clamp(y + step)); break
      default: return
    }
    e.preventDefault()
  }
  return (left: number, top: number, color: string, text: string) => {
    x = left
    y = top
    thumb.style.left = `${x * 100}%`
    thumb.style.top = `${y * 100}%`
    thumb.style.setProperty('--thumb', color)
    node.setAttribute('aria-valuenow', String(Math.round(x * (line ? 360 : 100))))
    node.setAttribute('aria-valuetext', text)
  }
}

export function colorPicker(root: HTMLElement, onChange: (hex: Hex) => void) {
  // Derive the gradient stops from the same HSV scale as the colour under the thumb.
  root.parentElement!.style.setProperty('--hues', Array.from({ length: 7 }, (_, i) => pureHue(i * 60)).join(','))
  root.style.setProperty('--black', fromHSV({ h: 0, s: 0, v: 0 }))
  root.style.setProperty('--white', fromHSV({ h: 0, s: 0, v: 1 }))
  const sv = root.querySelector<HTMLElement>('.color-sv')!
  const hue = root.querySelector<HTMLElement>('.color-hue')!
  const [hex, ...channels] = root.querySelectorAll<HTMLInputElement>('input')
  let value: Hex
  let hsv: HSV
  const placeSV = slider(sv, false, (x, y) => drag({ h: hsv.h, s: x, v: 1 - y }))
  const placeHue = slider(hue, true, x => drag({ ...hsv, h: x * 360 }))

  function draw(typing?: HTMLInputElement) {
    const { h, s, v } = hsv
    const sat = Math.round(s * 100), brightness = Math.round(v * 100)
    const hueColor = pureHue(h)
    sv.style.setProperty('--hue', hueColor)
    placeSV(s, 1 - v, value, tr(`饱和度 ${sat}%，亮度 ${brightness}%`, `Saturation ${sat}%, brightness ${brightness}%`))
    placeHue(h / 360, .5, hueColor, tr(`色相 ${Math.round(h)}°`, `Hue ${Math.round(h)}°`))
    if (typing !== hex) hex.value = value.slice(1)
    rgb(value).forEach((n, i) => { if (typing !== channels[i]) channels[i].value = String(n) })
  }

  // Keep the exact thumb positions when dragging, not their rounded RGB values.
  function drag(next: HSV) {
    hsv = next
    value = fromHSV(next)
    draw()
    onChange(value)
  }

  function type(field: HTMLInputElement, next: Hex) {
    hsv = toHSV(next, hsv)
    value = next
    draw(field)
    onChange(value)
  }
  hex.oninput = () => {
    const next = parseHex(hex.value)
    if (next) type(hex, next)
  }
  channels.forEach((field, i) => {
    field.oninput = () => {
      if (!/^\d+$/.test(field.value.trim())) return
      const parts = rgb(value)
      parts[i] = Math.min(255, Number(field.value))
      if (field.value !== String(parts[i])) field.value = String(parts[i])
      type(field, toHex(parts))
    }
  })
  // Incomplete input is allowed until blur; revert it to the last valid colour.
  for (const field of [hex, ...channels]) field.onblur = () => draw()

  return {
    start(initial: Hex) {
      value = initial
      hsv = toHSV(initial)
      draw()
    },
    translate() {
      sv.setAttribute('aria-label', tr('饱和度和亮度', 'Saturation and brightness'))
      hue.setAttribute('aria-label', tr('色相', 'Hue'))
      hex.setAttribute('aria-label', tr('十六进制', 'Hex'))
      if (value) draw(document.activeElement instanceof HTMLInputElement ? document.activeElement : undefined)
    },
  }
}
