import type { Nt } from '@nexttodo/plugin'

const historyKey = 'recentTagFilters'
// Leave room in the 20 KB device store. Tag IDs created by NextTodo are UUIDs.
const historyLimit = 256

/** Record choices immediately, but keep the displayed order for the entire visit. */
export class FilterOrder {
  private recent: string[] = []
  private displayed: string[] = []
  private storage: Nt['storage']

  constructor(storage: Nt['storage']) { this.storage = storage }

  async load() {
    try {
      const saved = await this.storage.get(historyKey)
      if (Array.isArray(saved)) this.recent = saved.filter((id): id is string => typeof id === 'string').slice(0, historyLimit)
    } catch { /* A device preference must never block the notebook. */ }
  }

  use(id: string, parentId?: string) {
    if (this.recent[0] === id && (!parentId || this.recent[1] === parentId)) return
    const path = parentId ? [id, parentId] : [id]
    this.recent = [...path, ...this.recent.filter(other => !path.includes(other))].slice(0, historyLimit)
    void this.storage?.set(historyKey, this.recent).catch(() => {})
  }

  enter(selected?: string, parentId?: string) {
    // A direct link should be visible on arrival at both levels.
    const path = selected === undefined ? [] : parentId ? [selected, parentId] : [selected]
    this.displayed = [...path, ...this.recent]
  }

  ids(sorted: string[]) {
    // The empty ID is Untagged. All stays first outside this ordering.
    const available = new Set([...sorted, ''])
    this.displayed = [...new Set([...this.displayed.filter(id => available.has(id)), ...available])]
    return this.displayed
  }
}

/** Reserve space for the chevron only if the full row would overflow. */
export function visibleFilters(available: number, widths: number[], gap: number, more: number) {
  let used = 0, withMore = 0
  for (const [i, width] of widths.entries()) {
    used += (i ? gap : 0) + width
    if (used > available) return withMore
    if (used + gap + more <= available) withMore = i + 1
  }
  return widths.length
}

export const minFilterPadding = 9

/** Widths include the minimum padding on both sides, even for the chevron. */
export function filterLayout(available: number, widths: number[], more: number) {
  const minGap = 5, normalGap = 6
  const count = visibleFilters(available, widths, minGap, more)
  const overflow = count < widths.length
  const buttons = count + Number(overflow)
  if (buttons < 2) return { count, padding: minFilterPadding, gap: normalGap }

  const used = widths.slice(0, count).reduce((sum, w) => sum + w, overflow ? more : 0)
  const spaces = buttons - 1
  // Keep the usual gap while adjusting padding. Never stretch a complete row.
  const spare = available - used - normalGap * spaces
  const padding = Math.min(overflow ? 13 : 10, minFilterPadding + Math.max(0, spare) / (2 * buttons))
  const remaining = available - used - (padding - minFilterPadding) * 2 * buttons
  const gap = Math.max(minGap, Math.min(overflow ? 8 : normalGap, remaining / spaces))
  return { count, padding, gap }
}
