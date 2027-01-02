import { found } from './economy'
import { coldWorld, createWorld, step } from './index'
import { layOutBusiness } from './shapes'
import type { Base, Business, World } from './types'

// Test worlds in which everything except damage is held fixed.
export function closeMonths(w: World, months: number) {
  for (let i = 0; i < months * 30; i++) step(w)
}
function factory() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  const item = 15
  b.factories = ['製鋼所']
  b.stock = { ...b.reserves }
  b.plant!.stock[item] = 0
  return { w, b, f, item }
}
function utility() {
  const w = coldWorld(168),
    f = w.factions.f0
  f.budget = {
    ...f.budget, reserves: 1e6, trend: 1e8, revenue: 1e7, stress: 0, debt: 0,
  } as NonNullable<typeof f.budget>
  const b = found(w, f, 'colony', 'moon', '新都', 100000)
  const p = b.plant!
  const x = layOutBusiness({
    workers: 10, wage: 0.5, profit: -10, payroll: 6, revenue: 5, rate: 0.2,
    state: '減産', reason: '赤字', losses: 8, reserves: 0,
  })
  b.businesses = { [b.facilities[0].type]: x }
  b.stock.water = 0
  p.price[0] = 10
  p.made[0] = 2
  p.used[0] = 100
  return { w, b, p, f, x }
}
// No single sponsor can cover the 13 Cr gap, two together can.
function rescue() {
  const w = createWorld(42),
    b: Base = w.bases.b0
  w.bases = { [b.id]: b }
  const host = w.factions[b.ownerId]
  host.bank = undefined
  host.bilateral = {}
  if (host.budget?.finance) host.budget.finance.cash = 0
  for (const group of b.households!.groups) group.reserveTarget = 1e15
  const x: Business = {
    state: '休止', rate: 0, profit: -1, losses: 12, reason: '', reserves: 2,
    arrears: 12, delinquent: 12, capacity: 36, workers: 0, investor: '再建団',
  }
  const sponsor = (): Business => ({
    state: '稼働', rate: 1, profit: 5, losses: 0, reason: '', reserves: 19,
    capacity: 20,
  })
  b.businesses = { [b.facilities[3].type]: x, 出資者: sponsor(), 出資者二: sponsor() }
  const p = b.plant!
  p.price[3] = 10
  p.unitCost![3] = 1
  return { w, b, x, p }
}
export const fixtures = { factory, utility, rescue }
