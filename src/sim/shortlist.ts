import { START_DAY } from './core'

// Keep the best prices and rotate through the rest. Eight consecutive
// reviews cover even the slowest survey cadence (lines.ts). Vary the
// phase by port so merchants don't all approach the same sellers.
const leaders = 8
export const marketLimit = 2 * leaders

// The leaders and the rotating tail always form at most two ordered
// ranges. When a tail wraps, its low indices join the first range.
// Scan directly so different ports can select from the same ranked book
// without copying up to sixteen references for every pair of bids.
export class RankWindow {
  count = 0
  private prefix = 0
  private skip = 0

  select(size: number, day: number, port: string) {
    if (size <= marketLimit) {
      this.count = this.prefix = size
      this.skip = 0
      return
    }
    const month = Math.floor((day - START_DAY) / 30)
    const rest = size - leaders
    const phase = month + (Number(port.slice(1)) || 0)
    const start = ((phase % rest) + rest) % rest
    this.prefix = leaders + Math.max(0, start + leaders - rest)
    this.skip = leaders + start - this.prefix
    this.count = marketLimit
  }

  index(k: number) {
    return k < this.prefix ? k : k + this.skip
  }
}

// Consumers that need the list itself keep the original array semantics.
export function shortlist<T>(
  ranked: T[],
  day: number,
  port: string,
  scratch?: T[],
) {
  if (ranked.length <= marketLimit) return ranked
  const range = new RankWindow()
  range.select(ranked.length, day, port)
  const result = scratch ?? []
  for (let k = 0; k < range.count; k++) result[k] = ranked[range.index(k)]
  result.length = range.count
  return result
}
