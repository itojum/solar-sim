import { factoryItems, firstFactory } from './factories'
import type { Base, Business, World } from './types'

// Ten equal rights on an existing workshop, compressed by operator.
// Empty owner denotes the local cooperative. No duplicate physical stock.
export type Lot = {
  owner: string
  units: number
  stopped?: boolean
  result: number
  made: number
  sales: number
}
export type Workshop = {
  item: number
  lots: Lot[]
  active: number
  streak: number
  pledged: number
  book: number
  last?: number
}
export function splitLot(p: Workshop, from: string, to: string, units: number) {
  const seller = p.lots.find((x) => x.owner === from)
  if (
    !seller ||
    !Number.isSafeInteger(units) ||
    units <= 0 ||
    units > seller.units ||
    from === to ||
    (!from && p.pledged > 0)
  )
    return false
  let buyer = p.lots.find((x) => x.owner === to)
  if (!buyer) {
    buyer = { owner: to, units: 0, made: 0, sales: 0, result: 0 }
    p.lots.push(buyer)
  }
  seller.units -= units
  buyer.units += units
  if (!seller.units) p.lots.splice(p.lots.indexOf(seller), 1)
  refreshCapacity(p)
  return true
}
export function refreshCapacity(p: Workshop) {
  let live = 0
  for (const l of p.lots) if (!l.stopped) live += l.units
  p.active = live / 10
}
export function allocate(p: Workshop, b: Base, x: Business) {
  const total = p.active * 10
  let made = b.plant?.made[p.item] ?? 0,
    sales = x.revenue ?? 0,
    profit = x.profit
  let left = total
  for (const l of p.lots) {
    const n = l.stopped ? 0 : l.units
    const fraction = left ? n / left : 0
    l.made = made * fraction
    l.sales = sales * fraction
    l.result = profit * fraction
    made -= l.made
    sales -= l.sales
    profit -= l.result
    left -= n
  }
}
export function closePlots(w: World) {
  for (const id in w.bases) {
    const b = w.bases[id]
    for (const key in b.plots) b.plots[key].pledged = 0
    if (
      !b.businesses ||
      !b.plant ||
      b.unmanned ||
      b.ring ||
      b.kind === 'station' ||
      b.status === 'abandoned'
    )
      continue
    for (const name of b.factories ?? []) {
      const item = factoryItems(name)[0],
        x = b.businesses[name]
      if (!(item >= firstFactory) || !x || !x.capacity) continue
      const plots = (b.plots ??= {})
      const p: Workshop = (plots[name] ??= {
        item,
        active: 1,
        lots: [{ owner: '', units: 10, made: 0, sales: 0, result: 0 }],
        streak: 0,
        pledged: 0,
        book: 0,
      })
      if (p.last === w.day) continue
      p.last = w.day
      p.book = x.capitalBase ?? x.capacity
      p.streak =
        x.profit > 0 &&
        !x.subsidy &&
        !x.arrears &&
        x.state === '稼働' &&
        b.plant.made[item] > 0
          ? p.streak + 1
          : 0
      allocate(p, b, x)
    }
  }
  for (const id in w.factions) {
    for (const loan of w.factions[id].bank?.book ?? []) {
      const p = w.bases[loan.base]?.plots?.[loan.name]
      if (p && loan.balance > 0) p.pledged += loan.balance
    }
  }
}
