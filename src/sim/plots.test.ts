import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { closePlots, splitLot, refreshCapacity, allocate, cooperative, productionShare } from './plots'
import { powerShare } from './operatorMode'
import { ownerOutput } from './ownerStock'
import { operatingSites, withWorkplaces } from './workplaces'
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

it('closes newly linked plots in factory order after the payroll roster was read', () => {
  const w = coldWorld(0)
  const b = w.bases.b0
  w.bases = { [b.id]: b }
  b.factories = ['製鋼所', 'ガラス工場', 'アルミ合金工場']
  const line = {
    state: '稼働' as const, rate: 1, capacity: 100, profit: 30,
    reason: '', reserves: 50, losses: 0,
  }
  b.businesses = {
    アルミ合金工場: { ...line, revenue: 8 },
    ガラス工場: { ...line, revenue: 9 },
    製鋼所: { ...line, revenue: 10 },
  }
  const old = cooperative(15)
  b.plots = { 製鋼所: old }
  withWorkplaces(() => {
    expect(operatingSites(b)[2].plot).toBe(old)
    b.plots!.製鋼所 = cooperative(15)
    closePlots(w)
    expect(old.last).toBeUndefined()
    expect(Object.keys(b.plots!)).toEqual(b.factories)
    expect(b.factories!.map((name) => b.plots![name].lots[0].sales)).toEqual([10, 9, 8])
  })
})

it('shares the ordered input lots and power bill only among current operators', () => {
  const b = coldWorld(0).bases.b0, plant = b.plant!
  const p = cooperative(15)
  splitLot(p, '', 'a', 2)
  splitLot(p, '', 'b', 3)
  p.lots[1].method = '省電力'
  plant.salePrice = []
  plant.salePrice[2] = 7
  plant.salePrice[5] = 4
  plant.inputLots = [15, 2, 10, 16, 2, 90, 15, 5, 9, 15, 2, 6]
  const post = () => ownerOutput(p, b, 0, 10, 100, 0, 0, 100, 0, 5)
  post()
  for (const lot of p.lots.slice(1)) {
    const fraction = productionShare(p, lot)
    const power = powerShare(p, lot)
    expect(p.accounts![lot.owner].inputs).toEqual([
      2, 10 * fraction * power, 7,
      5, 9 * fraction, 4,
      2, 6 * fraction * power, 7,
    ])
  }
  p.lots[1].stopped = true
  refreshCapacity(p)
  plant.inputLots = [16, 5, 9, 15, 2, 8]
  post()
  expect(p.accounts!.a.inputs).toEqual([])
  expect(p.accounts!.b.inputs).toEqual([2, 3, 7])
})
