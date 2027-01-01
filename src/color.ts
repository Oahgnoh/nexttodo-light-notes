export type Hex = `#${string}`
type RGB = [number, number, number]
export type HSV = { h: number; s: number; v: number }

export function parseHex(value: string): Hex | undefined {
  const digits = value.trim().replace(/^#/, '')
  if (/^[\da-f]{6}$/i.test(digits)) return `#${digits.toLowerCase()}`
}

export function rgb(hex: Hex): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

export function toHex(channels: RGB): Hex {
  return `#${channels.map(c => c.toString(16).padStart(2, '0')).join('')}`
}

// Hue is undefined on the grey axis, as is saturation at black. Keep the
// user's position on the pad so going through those colours is reversible.
export function toHSV(hex: Hex, previous?: HSV): HSV {
  const [r, g, b] = rgb(hex)
  const peak = Math.max(r, g, b)
  const span = peak - Math.min(r, g, b)
  let h = previous?.h ?? 0
  if (span) {
    const sector = peak === r ? (g - b) / span : peak === g ? 2 + (b - r) / span : 4 + (r - g) / span
    h = (sector < 0 ? sector + 6 : sector) * 60
  }
  return { h, s: peak ? span / peak : previous?.s ?? 0, v: peak / 255 }
}

export function fromHSV({ h, s, v }: HSV): Hex {
  const sector = (h % 360) / 60
  const chroma = v * s
  const mid = chroma * (1 - Math.abs(sector % 2 - 1))
  const bands = [chroma, mid, 0, 0, mid, chroma]
  const at = (offset: number) => Math.round(255 * (bands[(Math.floor(sector) + offset) % 6] + (v - chroma)))
  return toHex([at(0), at(4), at(2)])
}

// Match the contrast bounds for NextTodo folder icons, without changing the
// underlying colour in the picker. The tick sits on the unadjusted swatch.
export function tones(hex: Hex) {
  const linear = rgb(hex).map(c => c / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  const y = .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
  function tone(target: number, end: 0 | 1) {
    const amount = (target - y) / (end - y)
    const channel = (c: number) => {
      const v = c + (end - c) * amount
      const encoded = v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055
      return (end ? Math.ceil : Math.floor)(encoded * 255)
    }
    return toHex([channel(linear[0]), channel(linear[1]), channel(linear[2])])
  }
  const max = 1.05 / 2.2 - .05
  const min = .14308653364610913 // 3:1 against NextTodo's dark group surface
  return {
    light: y > max ? tone(max, 0) : hex,
    dark: y < min ? tone(min, 1) : hex,
    tick: y > max ? '#171d1a' : '#ffffff',
  }
}
