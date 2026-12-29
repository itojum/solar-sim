import { engine } from '../wasm/engine'
import { combine } from './shipCosts'
import { empty, resources } from './core'
import { quoteStores } from './national'
import { orbitalDelivery } from './orbitalSites'
import { commissioningDepot } from './orbitalDepot'
import { companyBudget } from './companyCapital'
import { marketAccess } from './tradeAccess'
import type { OrbitFunding } from './orbitalAccess'
import type { Base, Goods, World } from './types'

// Only price profitable candidates. Recompute at award because another
// system can already have drawn on the same head office this closing.
export function orbitFunding(
  w: World,
  host: string,
  capital: number,
  reserve: number,
): OrbitFunding | undefined {
  if (w.orbitCompanies === false || !w.companies || !(capital > 0)) return
  const offers = []
  for (const f of Object.values(w.companies)) {
    const units = Math.floor((25 * companyBudget(f)) / capital)
    if (units < 1 || !w.factions[f.country] || w.factions[f.country].mergedInto)
      continue
    const access = marketAccess(w, f.country, host)
    if (access === '全面禁輸' || access === '経済制裁') continue
    offers.push({ id: f.id, units, local: Number(f.country === host) })
  }
  offers.sort((a, b) => b.local - a.local || b.units - a.units)
  const [first, second] = offers
  if (!first) return
  const n = Math.min(100, first.units)
  const companies: Record<string, number> = { [first.id]: n }
  if (n < 100 && second) companies[second.id] = Math.min(100 - n, second.units)
  return { reserve, companies }
}

// Only the host resolves routes, identifies accounts and issues stock receipts.
// Zig selects, re-prices and settles all systems against one shared balance sheet.
export type ColonyOffer = {
  p: Base
  key: string
  kit: Goods
  delivery: NonNullable<ReturnType<typeof orbitalDelivery>>
}
type Candidate = ColonyOffer & { cost: number; run: number; net: number }

export function fundColonies(w: World, bids: Candidate[]) {
  const hosts = [...new Set(bids.map((b) => b.p.ownerId))]
  const groups = [...new Set(bids.map((b) => b.key))]
  const firms =
    w.orbitCompanies === false ? [] : Object.values(w.companies ?? {})
  const initial = { ...empty(), metal: 20, energy: 10, water: 2.4, food: 1.2 }
  const quotes = bids.map(({ p, kit, delivery }) => {
    const goods = combine(kit, delivery.cost)
    const stores = resources.some((r) => p.stock[r] < goods[r])
      ? undefined
      : quoteStores(w, p.ownerId, goods, 0, 0, [], p)
    const route = firms.length && orbitalDelivery(w, p, p.bodyId, initial)
    return {
      stores,
      supplies: route ? combine(initial, route.cost) : undefined,
    }
  })
  const hostStart = 4 + 13 * firms.length
  const groupStart = hostStart + 3 * hosts.length
  const accessStart = groupStart + 2 * groups.length
  const bidStart = accessStart + hosts.length * firms.length
  const ledger = engine!.world!.ledger(
    206,
    bidStart + bids.length * 25,
    (data) => {
      data.set([firms.length, hosts.length, groups.length, bids.length])
      let i = 4
      for (const f of firms) {
        const country = w.factions[f.country]
        data.set(
          [
            f.cash,
            f.capital,
            f.debt ?? 0,
            Number(!!f.closed),
            Number(!!f.overdue),
            Number(!!f.defaulted),
            f.branches.length,
            Number(f.branches.some((r) => r.losses)),
            Number(!!country && !country.mergedInto),
            Number(
              f.closed === undefined &&
                !f.id.includes('/') &&
                w.companies?.[f.id] === f,
            ),
            f.invested,
            f.orbitPaid ?? 0,
          ],
          i,
        )
        i += 13
      }
      for (const id of hosts) {
        const host = w.factions[id]
        data.set([host.budget!.reserves, host.settlementBill ?? 0], i)
        i += 3
      }
      i = accessStart
      for (const id of hosts)
        for (const f of firms) {
          const a = marketAccess(w, f.country, id)
          data[i++] =
            a === '国内' ? 2 : a === '全面禁輸' || a === '経済制裁' ? 0 : 1
        }
      for (const [j, { p, key, cost, run, net }] of bids.entries()) {
        const { stores, supplies } = quotes[j]
        data.set(
          [
            hosts.indexOf(p.ownerId),
            groups.indexOf(key),
            net,
            cost,
            run,
            stores?.bill ?? -1,
            Number(!!supplies),
          ],
          i,
        )
        for (const [k, r] of resources.entries()) {
          data[i + 7 + k] = p.plant!.salePrice?.[k] || p.plant!.price[k]
          data[i + 12 + k] = supplies?.[r] ?? 0
        }
        i += 25
      }
    },
  )
  for (const [j, f] of firms.entries()) {
    const i = 4 + 13 * j
    if (!ledger[i + 12]) continue
    f.cash = ledger[i]
    f.invested = ledger[i + 10]
    f.orbitPaid = ledger[i + 11]
  }
  for (const [j, id] of hosts.entries()) {
    const i = hostStart + 3 * j
    if (!ledger[i + 2]) continue
    const host = w.factions[id]
    host.budget!.reserves = ledger[i]
    host.settlementBill = ledger[i + 1]
  }
  const builds = []
  for (let k = 0; k < groups.length; k++) {
    const group = ledger[groupStart + 2 * k + 1]
    if (group < 0) break
    const j = ledger[groupStart + 2 * group]
    const i = bidStart + 25 * j
    if (!ledger[i + 24]) continue
    const { p, delivery } = bids[j],
      { stores } = quotes[j]
    const d = commissioningDepot(p, delivery)
    const construction = ledger[i + 23],
      state = ledger[i + 22]
    if (state < 100) {
      const shares: Record<string, number> = {}
      for (const offset of [18, 20]) {
        const units = ledger[i + offset + 1]
        if (units) shares['company/' + firms[ledger[i + offset]].id] = units
      }
      if (state) shares['state/' + p.ownerId] = state
      const reserve = ledger[i + 17]
      d.rights = { shares, escrow: {}, policy: 'open' }
      d.project = {
        construction,
        reserves: reserve,
        target: reserve,
        payouts: 0,
      }
    }
    const fuel = p.stock.fuel
    stores!.take()
    builds.push({ p, d, construction, propellant: fuel - p.stock.fuel })
  }
  return builds
}
