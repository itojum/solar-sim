import { expect, it } from 'vitest'
import { coldWorld, START_DAY } from './index'
import {
  reviewSupply,
  exportable,
  settleRelief,
  worksWeight,
} from './regionalPolicy'
import { bookSale, closeAccounts } from './accounts'
import { reviewPolicies } from './tariff'
import { closeBudget } from './budget'
import { relationKey, YEAR } from './core'

function demand() {
  const blank = () => new Array<number>(40).fill(0)
  return {
    ordered: blank(),
    unmet: blank(),
    alternate: blank(),
    exports: blank(),
    curtailed: blank(),
  }
}

function fixture() {
  const w = coldWorld(2026)
  const from = w.bases.b0
  const to = w.bases.b19
  const foreign = w.bases.b1
  const f = w.factions[from.ownerId]
  expect(to.ownerId).toBe(f.id)
  expect(foreign.ownerId).not.toBe(f.id)
  f.policy = '産業保護'
  f.values.caution = 50
  const sale = demand(),
    order = demand()
  w.day = START_DAY + 90
  w.ground = {
    day: w.day - 30,
    transit: [],
    flows: { [from.id]: sale, [to.id]: order },
  }
  from.plant!.target[21] = from.plant!.stock[21] = 100
  function later(days = 30) {
    w.day += days
    w.ground!.day = w.day - 30
    reviewSupply(w)
  }
  return { w, f, order, sale, from, to, foreign, later }
}

it('keeps the minimum in existing stock, releases it for domestic use and revisits export limits after recovery', () => {
  const { w, order, sale, from, to, foreign, later } = fixture()
  reviewSupply(w)
  expect(exportable(w, from, to, 21, 100)).toBeCloseTo(85)
  expect(exportable(w, from, to, 21, 80)).toBe(80)
  expect(from.plant!.stock[21]).toBe(100)
  from.plant!.stock[21] = 15
  expect(exportable(w, from, foreign, 21, 15)).toBeCloseTo(0)
  order.ordered[21] = 80
  order.unmet[21] = order.curtailed[21] = 50
  sale.exports[21] = 70
  later()
  expect(exportable(w, from, foreign, 21, 15)).toBe(0)
  expect(exportable(w, from, to, 21, 15)).toBe(15)
  // An effective restriction should not cancel itself in the next month.
  sale.exports[21] = 0
  from.plant!.stock[21] = 100
  later()
  expect(exportable(w, from, foreign, 21, 100)).toBe(0)
  order.unmet[21] = order.curtailed[21] = 0
  later()
  expect(exportable(w, from, foreign, 21, 100)).toBeCloseTo(85)
})

it('allows profitable exports without input losses, waits for moderate cases and uses the national evidence on tariffs', () => {
  const { w, order, sale, from, to, foreign, later, f } = fixture()
  sale.exports[33] = 30
  order.ordered[33] = 100
  order.unmet[33] = 30
  reviewSupply(w)
  expect(exportable(w, from, foreign, 33, 30)).toBe(30)
  order.curtailed[33] = 30
  later()
  expect(exportable(w, from, foreign, 33, 30)).toBe(30)
  later(60)
  expect(exportable(w, from, foreign, 33, 30)).toBe(0)
  expect(worksWeight(w, to)).toBeCloseTo(1.15)
  expect(worksWeight(w, from)).toBe(1)
  closeAccounts(w)
  reviewPolicies(w)
  expect(f.duties!.adjustment[33]).toBeCloseTo(-0.03)
})

it('pays only delivered domestic freight, once, within the unused national subsidy budget', () => {
  const { w, f, order, from, to, foreign } = fixture()
  order.ordered[7] = order.curtailed[7] = order.unmet[7] = 20
  reviewSupply(w)
  f.subsidyBudget = { opening: false, limit: 5, requested: 0, paid: 0 }
  bookSale(w, from, to, 7, 10, 20, 50, f.id, 8)
  bookSale(w, foreign, to, 7, 10, 20, 50, foreign.ownerId, 9)
  bookSale(w, from, to, 7, 0, 20, 50, f.id, 7)
  const prior = to.merchants!
  closeAccounts(w)
  settleRelief(w)
  expect(to.merchants).toBeCloseTo(prior + 5)
  expect(f.subsidyBudget.requested).toBeCloseTo(8)
  expect(f.subsidyBudget.paid).toBe(5)
  expect(w.regionalPolicy!.byOwner[f.id].relief).toBe(5)
  closeBudget(w)
  expect((f.budget!.subsidy! * 30) / YEAR).toBeCloseTo(5)
})

it('keeps volumes, values and aid by supplier when the trade period closes', () => {
  const { w, f, order, from, to, foreign } = fixture()
  order.ordered[7] = order.curtailed[7] = order.unmet[7] = 20
  reviewSupply(w)
  f.subsidyBudget = { opening: false, limit: 5, requested: 0, paid: 0 }
  w.unposted = []
  w.relations[relationKey(foreign.ownerId, f.id)] = 90
  from.meter!.homeFood = 1.25
  bookSale(w, foreign, to, 7, 5, 20, 50, foreign.ownerId, 9)
  bookSale(w, from, to, 7, 10, 20, 50, f.id, 8)
  bookSale(w, foreign, to, 7, 3, 10, 20, foreign.ownerId, 4)
  bookSale(w, foreign, to, 7, 0, 20, 50, foreign.ownerId, 7)
  closeAccounts(w)
  const row = f.tradeWindow!.at(-1)!
  expect(row.incoming[7]).toBe(8)
  expect(row.volumes![foreign.ownerId][7]).toBe(8)
  expect(row.suppliers![foreign.ownerId][7]).toBe(130)
  expect(row.suppliers![f.id]).toBeUndefined()
  expect(f.subsidyBudget.paid).toBe(5)
  expect(f.subsidyBudget.requested).toBe(8)
})

it('holds the frontier resource plan for twelve months and replays the review from a save', () => {
  const { w, order, f, later } = fixture()
  order.ordered[1] = 100
  order.curtailed[1] = 75
  reviewSupply(w)
  expect(w.regionalPolicy!.byOwner[f.id].priority[1]).toBe(0.75)
  order.curtailed[1] = 0
  later(90)
  expect(w.regionalPolicy!.byOwner[f.id].priority[1]).toBe(0.75)
  const restored = JSON.parse(JSON.stringify(w))
  later(180)
  restored.day = w.day
  restored.ground.day = w.ground!.day
  reviewSupply(restored)
  expect(w.regionalPolicy!.byOwner[f.id].priority[1]).toBe(0)
  expect(restored.regionalPolicy).toEqual(w.regionalPolicy)
})

it('settles a period without domestic freight even when no relief is due', () => {
  const { w, f, order, from, to, foreign } = fixture()
  order.ordered[7] = order.curtailed[7] = order.unmet[7] = 20
  reviewSupply(w)
  f.subsidyBudget = { opening: false, limit: 5, requested: 0, paid: 0 }
  bookSale(w, foreign, to, 7, 10, 20, 50, foreign.ownerId, 9)
  closeAccounts(w)
  expect(w.regionalPolicy!.settled).toBe(w.day)
  bookSale(w, from, to, 7, 10, 20, 50, f.id, 8)
  closeAccounts(w)
  expect(f.subsidyBudget.requested).toBe(0)
})

it('staggers annual priorities and brings a serious resource loss forward without rewriting the previous plan', () => {
  const { w, foreign, later } = fixture()
  expect(foreign.ownerId).toBe('f1')
  const flow = demand()
  w.ground!.flows[foreign.id] = flow
  reviewSupply(w)
  const prior = w.regionalPolicy!.byOwner.f1
  flow.ordered[1] = 100
  flow.curtailed[1] = 30
  later() // month 4, f1 quarterly
  expect(w.regionalPolicy!.byOwner.f1.shortage[1]).toBe(0.3)
  expect(w.regionalPolicy!.byOwner.f1.priority[1]).toBe(0)
  const quarter = w.regionalPolicy!.byOwner.f1
  flow.curtailed[1] = 60
  later() // month 5, urgent
  expect(w.regionalPolicy!.byOwner.f1.priority[1]).toBe(0.6)
  expect(quarter.shortage[1]).toBe(0.3)
  expect(prior.priority[1]).toBe(0)
  flow.curtailed[1] = 0
  later(210) // month 12, f0 annual
  expect(w.regionalPolicy!.byOwner.f1.priority[1]).toBe(0.6)
  later() // month 13, f1 annual
  expect(w.regionalPolicy!.byOwner.f1.priority[1]).toBe(0)
})
