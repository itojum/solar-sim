import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { closePlots, splitLot, refreshCapacity, allocate } from './plots'
it('keeps physical stocks and stops only the defaulting 30% of capacity', () => {
  const w = coldWorld(0),
    b = w.bases.b0
  b.factories = ['製鋼所']
  b.businesses = {
    製鋼所: {
      capacity: 100,
      state: '稼働',
      reason: '',
      rate: 1,
      reserves: 500,
      profit: 20,
      revenue: 70,
      losses: 0,
    },
  }
  b.plant!.made[15] = 7
  const before = structuredClone(b.stock)
  closePlots(w)
  const p = b.plots!.製鋼所
  expect(splitLot(p, '', 'A', 3)).toBe(true)
  expect(splitLot(p, '', 'B', 2)).toBe(true)
  expect(splitLot(p, '', 'B', 6)).toBe(false)
  p.lots[1].stopped = true
  refreshCapacity(p)
  allocate(p, b, b.businesses.製鋼所)
  expect(p.active).toBe(0.7)
  expect(p.lots.map((l) => l.made)).toEqual([5, 0, 2])
  expect(p.lots.reduce((n, l) => n + l.sales, 0)).toBe(70)
  expect(splitLot(p, 'A', '', 3)).toBe(true)
  expect(p.active).toBe(1)
  p.pledged = 1
  expect(splitLot(p, '', 'B', 1)).toBe(false)
  expect(b.stock).toEqual(before)
})
