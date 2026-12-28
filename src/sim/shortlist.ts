import { START_DAY } from './core'

// Keep the best prices and rotate through the rest. Eight consecutive
// reviews cover even the slowest survey cadence (lines.ts). Vary the
// phase by port so merchants don't all approach the same sellers.
const leaders = 8
export const marketLimit = 2 * leaders

// Rank once per product. Small markets retain their original tie and
// summation order. Large ones retain price order even across wraparound,
// so the auction can still stop at the first unaffordable price.
// A caller scanning many ports can reuse one private list. The returned
// view must then be consumed before requesting the next shortlist.
export function shortlist<T>(
  ranked: T[],
  day: number,
  port: string,
  scratch?: T[],
) {
  if (ranked.length <= marketLimit) return ranked
  const month = Math.floor((day - START_DAY) / 30)
  const rest = ranked.length - leaders
  const phase = month + (Number(port.slice(1)) || 0)
  const start = ((phase % rest) + rest) % rest
  const end = start + leaders
  const result = scratch ?? []
  let n = 0
  const first = leaders + Math.max(0, end - rest)
  for (let i = 0; i < first; i++) result[n++] = ranked[i]
  for (let i = start; i < Math.min(end, rest); i++)
    result[n++] = ranked[leaders + i]
  result.length = n
  return result
}
