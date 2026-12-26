import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { found } from './economy'
import {
  yardPotential,
  shipyardLevel,
  shipyardRequirement,
  automatedYard,
} from './industry'
import { advanceYards, requestFreighter, yardDays } from './shipyard'
import { commission, readyDay } from './missionYard'
import { reviewYard, shouldRebuildYard, quoteYard } from './yardBusiness'

const cargo = { mass: 320, volume: 520 }
function fixture() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  delete b.parked
  for (const c of Object.values(w.bases)) if (c !== b) c.blockade = 'f2'
  const review = (months = 1) => {
    for (let i = 0; i < months; i++) {
      w.day += 30
      reviewYard(w, b, f)
    }
  }
  return { w, b, f, review }
}
it('reduces effective capacity and restarts an idle assembly line on an actual bid', () => {
  const { w, b, review } = fixture()
  const initial = yardDays(b, 22)
  review(5)
  const shop = b.businesses!.造船所
  expect(shop.state).toBe('減産')
  expect(shipyardLevel(b)).toBeCloseTo(yardPotential(b) * shop.rate)
  expect(yardDays(b, 22)).toBeGreaterThan(initial)
  review(6)
  expect(shop.state).toBe('休止')
  expect(shipyardLevel(b)).toBe(0)
  expect(requestFreighter(w, b, cargo)).toBe(true)
  expect(shop.state).toBe('減産')
  const order = b.shipOrders![0]
  expect(order.days).toBeGreaterThan(initial)
  const stock = { ...b.stock }
  for (let day = 1; day <= order.days; day++) {
    w.day++
    advanceYards(w)
    if (day % 30 === 0 && day < order.days)
      reviewYard(w, b, w.factions[b.ownerId])
    expect(shop.rate).toBeGreaterThan(0)
  }
  review()
  expect(shop.revenue).toBeCloseTo(order.hull.assetCr * 1.08)
  expect(shop.profit).toBeCloseTo(shop.revenue! - shop.cost!)
  expect(shop.profit).toBeGreaterThan(0)
  expect(b.stock).toEqual(stock)
  review()
  expect(shop.revenue).toBe(0)
  expect(shop.profit).toBeLessThan(0)
})
it('leaves closed berths unavailable until renewed demand and paid reconstruction', () => {
  const { w, b, f, review } = fixture()
  review(60)
  expect(b.businesses!.造船所.state).toBe('閉鎖')
  expect(b.facilities[5].level).toBe(0)
  expect(shouldRebuildYard(b)).toBe(false)
  const mine = found(w, f, 'colony', 'moon', '採掘区', 0)
  expect(requestFreighter(w, mine, cargo)).toBe(false)
  expect(shouldRebuildYard(b)).toBe(true)
  expect(readyDay(w, b, f, 'colony')).toBeUndefined()
  expect(shipyardLevel(b)).toBe(0)
  expect(b.shipOrders).toBeUndefined()
  review(4)
  expect(shouldRebuildYard(b)).toBe(false)
})
it('accounts for special missions only after payment and enforces real operating conditions', () => {
  const { w, b, f, review } = fixture()
  review(11)
  b.damage = 0.4
  expect(readyDay(w, b, f, 'warship')).toBeUndefined()
  expect(b.businesses!.造船所.state).toBe('休止')
  b.damage = 0
  const ready = readyDay(w, b, f, 'warship')!
  expect(ready).toBeGreaterThan(w.day)
  expect(commission(b, 12, ready, () => false)).toBe(false)
  expect(b.yardActivity?.sales).toBe(0)
  expect(commission(b, 12, ready, () => true)).toBe(true)
  review()
  expect(b.businesses!.造船所.revenue).toBeGreaterThan(0)
  expect(b.businesses!.造船所.rate).toBeGreaterThan(0)
})
it('treats level-zero automatic docks as absent when qualifying reconstruction', () => {
  const { w, f } = fixture()
  const mine = found(w, f, 'colony', 'moon', '自動化区', 0)
  mine.status = 'stable'
  mine.facilities[5] = { type: automatedYard, level: 0 }
  expect(shipyardRequirement(mine, f)).toMatch(/効率レベル/)
  expect(quoteYard(w, mine)).toBe(0)
  mine.facilities[5].level = 1
  reviewYard(w, mine, f)
  expect(mine.businesses!.造船所).toBeDefined()
  expect(mine.businesses![automatedYard]).toBeUndefined()
})

it('does not fund an insolvent dock from unanswered bids', () => {
  const { w, b, review } = fixture()
  delete b.dockParts
  b.plant!.stock[35] = 0
  for (let i = 0; i < 60; i++) {
    expect(requestFreighter(w, b, cargo)).toBe(false)
    review()
  }
  expect(b.businesses!.造船所.state).toBe('閉鎖')
  expect(b.facilities[5].level).toBe(0)
  expect(b.businesses!.造船所.revenue).toBe(0)
})
it('requires a physical component supply to rebuild after a bid', () => {
  const { w, b, review } = fixture()
  review(60)
  delete b.dockParts
  b.plant!.stock[35] = 0
  quoteYard(w, b)
  expect(shouldRebuildYard(b)).toBe(false)
  b.plant!.stock[35] = 5
  expect(shouldRebuildYard(b)).toBe(true)
})

it('posts dock upkeep above the fixed allowance in both costs and profit', () => {
  const { w, b, f } = fixture()
  reviewYard(w, b, f, undefined, { 造船所: 123 })
  const dock = b.businesses!.造船所
  expect(dock.cost).toBeCloseTo(123 + (dock.payroll ?? 0))
  expect(dock.profit).toBeCloseTo(dock.revenue! - dock.cost!)
})
