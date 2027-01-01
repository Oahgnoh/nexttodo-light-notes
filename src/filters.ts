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

  use(id: string) {
    if (this.recent[0] === id) return
    this.recent = [id, ...this.recent.filter(other => other !== id)].slice(0, historyLimit)
    void this.storage?.set(historyKey, this.recent).catch(() => {})
  }

  enter(selected?: string) {
    // A direct link to a tag should also be visible on arrival.
    this.displayed = selected === undefined ? this.recent : [selected, ...this.recent]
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
