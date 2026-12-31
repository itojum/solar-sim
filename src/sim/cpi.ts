import { baseIndex } from './baseIndex'
import type { Base, World } from './types'
import type { Accounts } from './accounts'
import data from '../data/economy.json'

// Fixed quantities per 1,000 inhabitants for 30 days. The benchmark must not
// change as household preferences, wages, rationing or market shares change.
// Stable catalogue indices avoid a dependency on the production/household loop.
export const retail = [0.14, 0, 0.23, 0.62, 0.15]
const r = data.resources
const basket = [
  [0, r.water.demand * 30 * retail[0]],
  [2, r.energy.demand * 30 * retail[2]],
  [3, r.food.demand * 30 * retail[3]],
  [4, r.fuel.demand * 30 * retail[4]],
  [5, 0.08],
  [27, 0.007],
  [28, 0.042],
  [30, 0.08],
  [31, 0.28],
  [32, 0.08],
] as const
export const consumerBasket = basket
const items = basket.map(([key]) => key)
const quantities = basket.map(([, amount]) => amount)

function cost(prices: ArrayLike<number>, quality?: ArrayLike<number>) {
  let total = 0
  for (let i = 0; i < items.length; i++) {
    const key = items[i]
    total += (prices[key] * quantities[i]) / (quality?.[key] ?? 1)
  }
  return total
}

export function consumerIndex(b: Base): number {
  const p = b.plant
  if (!p?.consumerBase) return 100
  const value = cost(p.price, p.quality)
  return value > 0 && Number.isFinite(value)
    ? (value * 100) / p.consumerBase
    : 100
}

// Establish one common reference basket before the opening forecast. Otherwise
// the forecast itself could change demand by revaluing households' purchasing power.
export function setConsumerBase(w: World, reference?: number) {
  if (!reference) {
    let value = 0,
      people = 0
    for (const b of Object.values(w.bases)) {
      if (
        !b.plant ||
        b.bodyId !== 'earth' ||
        b.status === 'abandoned' ||
        b.unmanned ||
        !(b.population > 0)
      )
        continue
      people += b.population
      value += cost(b.plant.price) * b.population
    }
    if (!(people > 0 && value > 0)) return
    reference = value / people
  }
  w.cpiBase = reference
  for (const b of Object.values(w.bases))
    if (b.plant) b.plant.consumerBase = reference
}

export function postCpi(w: World, indices?: Map<Base, number>) {
  if (!w.cpiBase) return
  for (const b of baseIndex(w).all) {
    const a = b.accounts
    if (!b.plant || !a?.residents || b.unmanned || b.status === 'abandoned')
      continue
    const cpi = (a.cpi = indices?.get(b) ?? consumerIndex(b))
    const include = (aggregate?: Accounts) => {
      if (aggregate?.residents)
        aggregate.cpi =
          (aggregate.cpi ?? 0) + cpi * (a.residents! / aggregate.residents)
    }
    include(w.factions[b.ownerId].accounts)
    include(w.bodyAccounts?.[b.bodyId])
  }
}

export function worldCpi(w: World, offEarth = false) {
  let total = 0,
    people = 0
  for (const id in w.bodyAccounts) {
    if (offEarth && id === 'earth') continue
    const a = w.bodyAccounts[id]
    if (!a.residents || !a.cpi) continue
    total += a.cpi * a.residents
    people += a.residents
  }
  return people > 0 ? total / people : undefined
}

export function cpiSnapshot(w: World) {
  if (!w.cpiBase || w.accountsDay === undefined) return
  const values: Record<string, number> = {}
  for (const id in w.factions) {
    const f = w.factions[id]
    if (!f.mergedInto && f.accounts?.cpi) values[id] = f.accounts.cpi
  }
  for (const id in w.bodyAccounts)
    if (w.bodyAccounts[id].cpi) values[id] = w.bodyAccounts[id].cpi!
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.accounts?.cpi) values[id] = b.accounts.cpi
  }
  const world = worldCpi(w),
    offEarth = worldCpi(w, true)
  if (world) values.world = world
  if (offEarth) values.offEarth = offEarth
  return values
}

// Audit only. Keep the allocations here out of postCpi's monthly loop.
// A stockout leaves the posted quote in the fixed basket.
export function consumerBreakdown(b: Base) {
  const p = b.plant
  if (!p?.consumerBase) return
  const points = basket.map(([item, units]) => ({
    item,
    points:
      (100 * units * p.price[item]) /
      ((p.quality?.[item] ?? 1) * p.consumerBase!),
    empty: p.stock[item] <= 0,
  }))
  const sum = points.reduce((n, row) => n + row.points, 0)
  if (sum > 0 && Number.isFinite(sum)) return points
}
