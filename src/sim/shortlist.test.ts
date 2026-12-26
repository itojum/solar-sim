import { expect, it } from 'vitest'
import { START_DAY } from './core'
import { marketLimit, shortlist } from './shortlist'

it('keeps small markets intact, including their summation order', () => {
  const rows = Array.from({ length: marketLimit }, (_, i) => -i)
  expect(shortlist(rows, START_DAY, 'b11')).toBe(rows)
})

it('bounds comparisons and keeps price order across wraparound', () => {
  for (const size of [17, 32, 256, 1024]) {
    const rows = Array.from({ length: size }, (_, i) => i)
    const seen = new Set<number>()
    for (let month = 0; month < size - 8; month++) {
      const picked = shortlist(rows, START_DAY + month * 30, 'b13')
      expect(picked).toHaveLength(16)
      expect(picked.slice(0, 8)).toEqual(rows.slice(0, 8))
      expect(picked.every((n, i) => !i || n > picked[i - 1])).toBe(true)
      for (const n of picked) seen.add(n)
    }
    expect(seen.size).toBe(size)
  }
})
