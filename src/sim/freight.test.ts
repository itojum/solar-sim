import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { empty } from './core'
import { freight, breakdown, type Freight } from './freight'
it('counts by origin, separates returns to Earth and excludes local runs', () => {
  const w = createWorld(21)
  w.flows = {
    'earth|earth': { ...empty(), water: 200 },
    'earth|moon': { ...empty(), water: 12 },
    'mars|earth': { ...empty(), water: 6 },
    'mars|moon': { ...empty(), water: 2 },
  }
  const old = freight(w)
  const items = breakdown(old)
  expect(items.find((x) => x.r === 'water')?.share).toBe(0.4)
  expect(items.find((x) => x.r === 'fuel')?.share).toBeNull()
  w.flows['mars|moon'].water += 4
  expect(breakdown(freight(w), old).find((x) => x.r === 'water')).toMatchObject(
    { between: 4, share: 1, total: 4 },
  )
})
if (import.meta.env.VITE_FREIGHT === '1')
  it('checks the 2400 freight mix', () => {
    const w = createWorld(Number(import.meta.env.VITE_SEED ?? 2026))
    const dates: Freight[] = []
    for (const year of [2300, 2390, 2400]) {
      const day = (Date.UTC(year, 0, 1) - 946728000000) / 86400000
      while (w.day < day) step(w)
      dates.push(freight(w))
    }
    for (const before of [undefined, dates[0], dates[1]]) {
      const items = breakdown(dates[2], before)
      const total = items.reduce((n, x) => n + x.total, 0)
      console.table(
        items.map((x) =>
          Object.fromEntries(
            Object.entries(x).map(([key, v]) => [
              key,
              typeof v === 'number' ? +v.toFixed(5) : v,
            ]),
          ),
        ),
      )
      console.log(
        'share',
        1 - items.reduce((n, x) => n + x.earth, 0) / total,
        'return',
        items.reduce((n, x) => n + x.inward, 0) / total,
      )
    }
    console.log(
      'routes',
      Object.entries(w.flows)
        .filter(([k]) => k.split('|')[0] !== 'earth')
        .sort(
          (a, b) =>
            Object.values(b[1]).reduce((x, y) => x + y) -
            Object.values(a[1]).reduce((x, y) => x + y),
        )
        .slice(0, 4),
    )
  }, 150000)
