import { powerRatio, powerShare } from './operatorMode'
import { facilityName } from './factories'
import type { Base } from './types'
import { outputWeight, productionShare, type Workshop } from './plots'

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
  stockChange?: number
  inputs?: number[]
  inputCost?: number
  delivered?: number
  refused?: number
}
export function workshop(b: Base, i: number) {
  return i >= 0 && b.plots ? b.plots[facilityName(b, i)!] : undefined
}
// Draw only goods already on the owner's closing balance. Reserve earlier
// local withdrawals and spot sales before offering anything to a carrier.
export function loadOwners(b: Base, i: number, quantity: number) {
  const p = workshop(b, i)
  if (!p?.accounts) return
  const s = b.enterpriseStock!
  let all = Math.max(
    0,
    s.quantity[i] - (s.direct?.[i] ?? 0) - (s.loaded?.[i] ?? 0),
  )
  for (const id in p.accounts) all += p.accounts[id].stock
  if (!(all > 0)) return
  const free = Math.max(
    0,
    all - Math.max(0, s.shipped[i] - (s.direct?.[i] ?? 0)),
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
    a.delivered = (a.delivered ?? 0) + units * ratio
    a.refused = (a.refused ?? 0) + units * (1 - ratio)
  }
  return landed
}
// Only numeric positions in the current synchronous posting, never saved.
const inputPositions: number[] = []

// Separate weighted average cost for each owner. Only the residual demand,
// physical space and production belong to the cooperative.
export function ownerOutput(
  p: Workshop,
  b: Base,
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
    soldCost = 0,
    writeOff = 0,
    sold = 0,
    held = 0,
    share = 0
  // Owners of a split workshop draw on the same ordered material lots.
  // Look them up once, before apportioning them among the working lines.
  const weight = outputWeight(p)
  const plant = b.plant!, lots = plant.inputLots
  let count = 0
  let power: number | undefined
  if (lots)
    for (let k = 0; k < lots.length; k += 3)
      if (lots[k] === p.item) inputPositions[count++] = k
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
    const fraction = productionShare(p, l, weight)
    share += fraction
    // Inputs change hands as issued to the line, so the port never
    // pledges a second warehouse of materials already in finished goods.
    if (a.inputs) a.inputs.length = 0
    a.inputCost = 0
    if (fraction && lots)
      for (let j = 0; j < count; j++) {
        const k = inputPositions[j]
        const item = lots[k + 1]
        const adjust = item === 2 && p.item >= 15
          ? powerShare(p, l, (power ??= powerRatio(p)))
          : 1
        const units = lots[k + 2] * fraction * adjust
        const price = plant.salePrice?.[item] || plant.price[item]
        ;(a.inputs ??= []).push(item, units, price)
        a.inputCost += units * price
      }
    const units = a.stock * (1 - loss) + made * fraction
    const value = a.value * (1 - loss) + produced * fraction
    const expense = a.cost + a.value + produced * fraction - value * keep
    opening += a.value + a.transit + a.cost
    soldCost += a.cost + value * sell
    writeOff += Math.max(0, expense - a.cost - value * sell)
    a.sales = (units * sell + a.accepted) * price
    a.margin = a.sales - expense
    a.stockChange = value * keep - a.value - a.cost
    revenue += a.sales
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
    soldCost,
    writeOff,
    sold,
    held,
    remaining: 1 - share,
    spoilage: prior * loss,
  }
}

// An unlaunched voyage returns the original lots at their original cost.
export function unloadOwners(b: Base, i: number, manifest: Manifest) {
  const accounts = workshop(b, i)?.accounts
  for (const line of manifest) {
    const a = accounts?.[line.owner]
    if (!a) continue
    a.afloat = Math.max(0, a.afloat - line.units)
    a.transit = Math.max(0, a.transit - line.cost)
    a.stock += line.units
    a.value += line.cost
  }
}
