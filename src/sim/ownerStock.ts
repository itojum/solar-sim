import { factoryFor } from './factories'
import type { Base } from './types'
import type { Workshop } from './plots'

export type Manifest = { owner: string; units: number; cost: number }[]
export type StockAccount = {
  stock: number
  value: number
  afloat: number
  transit: number
  arrived: number
  accepted: number
  cost: number
  sales: number
  margin: number
}
export function workshop(b: Base, i: number) {
  return i >= 15 && b.plots ? b.plots[factoryFor(i)!] : undefined
}
// Draw only goods already on the owner's closing balance. Reserve earlier
// local withdrawals and spot sales before offering anything to a carrier.
export function loadOwners(b: Base, i: number, quantity: number) {
  const p = workshop(b, i)
  if (!p?.accounts) return
  const s = b.enterpriseStock!
  let all = s.quantity[i]
  for (const id in p.accounts) all += p.accounts[id].stock
  if (!(all > 0)) return
  const free = Math.max(
    0,
    all - s.shipped[i] - (s.loaded?.[i] ?? 0) - (b.plant?.used[i] ?? 0),
  )
  const part = Math.min(free, quantity) / all
  let manifest: Manifest | undefined
  for (const owner in p.accounts) {
    const a = p.accounts[owner]
    const units = a.stock * part,
      cost = a.value * part
    if (!(units > 0)) continue
    a.stock -= units
    a.value -= cost
    a.afloat += units
    a.transit += cost
    ;(manifest ??= []).push({ owner, units, cost })
  }
  return manifest
}
export function landOwners(
  b: Base,
  i: number,
  manifest: Manifest,
  ratio: number,
) {
  let landed = 0
  const p = workshop(b, i)
  for (const { owner, units, cost } of manifest) {
    const a = p?.accounts?.[owner]
    if (!a) continue
    landed += units
    a.afloat = Math.max(0, a.afloat - units)
    a.transit = Math.max(0, a.transit - cost)
    a.arrived += units
    a.accepted += units * ratio
    a.cost += cost
  }
  return landed
}
// Separate weighted average cost for each owner. Only the residual demand,
// physical space and production belong to the cooperative.
export function ownerOutput(
  p: Workshop,
  prior: number,
  made: number,
  produced: number,
  spoiled: number,
  demand: number,
  stock: number,
  reserved: number,
  price: number,
) {
  const accounts = (p.accounts ??= {})
  let all = prior
  for (const id in accounts) all += accounts[id].stock
  const loss = all > 0 ? Math.min(1, spoiled / all) : 0
  const available =
    all * (1 - loss) + made - Math.min(reserved, prior * (1 - loss))
  const sell = available > 0 ? Math.min(1, demand / available) : 0
  const keep = available > 0 ? Math.min(1 - sell, stock / available) : 0
  let opening = 0,
    inventory = 0,
    transit = 0,
    revenue = 0,
    received = 0,
    soldCost = 0,
    writeOff = 0,
    sold = 0,
    held = 0,
    share = 0
  for (const l of p.lots) {
    if (!l.owner) continue
    const a = (accounts[l.owner] ??= {
      stock: 0,
      value: 0,
      afloat: 0,
      transit: 0,
      arrived: 0,
      accepted: 0,
      cost: 0,
      sales: 0,
      margin: 0,
    })
    const fraction = l.stopped ? 0 : l.units / (10 * p.active)
    share += fraction
    const units = a.stock * (1 - loss) + made * fraction
    const value = a.value * (1 - loss) + produced * fraction
    const expense = a.cost + a.value + produced * fraction - value * keep
    opening += a.value + a.transit + a.cost
    soldCost += a.cost + value * sell
    writeOff += Math.max(0, expense - a.cost - value * sell)
    a.sales = (units * sell + a.accepted) * price
    a.margin = a.sales - expense
    revenue += a.sales
    received += a.accepted * price
    sold += units * sell
    a.stock = units * keep
    a.value = value * keep
    held += a.stock
    inventory += a.value
    transit += a.transit
    a.arrived = a.cost = a.accepted = 0
  }
  return {
    opening,
    inventory,
    transit,
    revenue,
    received,
    soldCost,
    writeOff,
    sold,
    held,
    remaining: 1 - share,
    spoilage: prior * loss,
  }
}
