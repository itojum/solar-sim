import { START_DAY } from './core'

// Rotate the non-leading offers for each importer after comparing
// eligible suppliers on estimated landed price.
const leaders = 8
export const marketLimit = 2 * leaders

// Preserve the original order, including when the rotating window wraps.
export function shortlist<T>(ranked: T[], day: number, port: string) {
  if (ranked.length <= marketLimit) return ranked
  const month = Math.floor((day - START_DAY) / 30)
  const rest = ranked.length - leaders
  const phase = month + (Number(port.slice(1)) || 0)
  const start = ((phase % rest) + rest) % rest
  const end = start + leaders
  const result = ranked.slice(0, leaders)
  for (let i = 0; i < end - rest; i++) result.push(ranked[leaders + i])
  for (let i = start; i < Math.min(end, rest); i++)
    result.push(ranked[leaders + i])
  return result
}
