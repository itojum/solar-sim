import { serviceRoutes, withServiceRoutes } from './serviceRoutes'
import { remoteRate } from './businessOffice'
import { expect, it } from 'vitest'
import { createWorld } from './index'
import { testEngine } from '../test/wasm'
import { businessDebt } from './credit'
import { relationKey } from './core'
import {
  channels,
  remoteClients,
  reserveClients,
  settleClients,
} from './clientServices'
import { remoteMarkets, reserveMarkets } from './clientServicesWasm'

it('matches Zig corporate reservations and refunds across all three remote channels', () => {
  const w = createWorld(2026)
  const ref = structuredClone(w)
  const e = testEngine()
  function run(x: typeof w, zig: boolean) {
    const sites = [x.bases.b0, x.bases.b1, x.bases.b2, x.bases.b3]
    const [buyer, domestic, foreign, embargo] = sites
    foreign.ownerId = 'f1'
    embargo.ownerId = 'f2'
    buyer.ownerId = domestic.ownerId = 'f0'
    x.relations[relationKey('f0', 'f1')] = 80
    x.relations[relationKey('f0', 'f2')] = -100
    buyer.bodyId = 'moon'
    for (const b of sites) {
      b.stock.energy = 100
      b.blockade = undefined
      if (b !== buyer) continue
      Object.assign(b.businesses!.製鋼所, {
        state: '稼働',
        newHire: false,
        reserves: 550,
        workers: 8,
        payroll: 100,
        turnoverTrend: 10000,
        arrears: 1,
        customerFunds: 5,
        profit: 0.01,
        earningsTrend: 80,
      })
    }
    const settle = zig
      ? reserveMarkets(e.world!, x, sites)
      : (() => {
          const books = sites.map((b) =>
            reserveClients(b, businessDebt(x.factions[b.ownerId].bank, b.id))!,
          )
          return () => sites.forEach((b, i) => settleClients(b, books[i], true))
        })()
    const opening = structuredClone(
      sites.map((b) => ({
        market: b.serviceMarket,
        office: b.businessOffice,
        shops: b.businesses,
      })),
    )
    for (const b of sites) {
      const m = b.serviceMarket!
      for (const k of channels) {
        const s = m[k]
        const local = b === buyer
        s.price = local ? 4 : 1
        s.quality = 1
        s.capacity = local ? 0 : b === domestic ? 3 : b === foreign ? 10 : 1e10
        s.served = s.remoteOut = 0
        if (!local) s.clients!.bought = s.clients!.budget
      }
      m.情報通信.served = m.情報通信.need = 1
      if (b.academy) {
        b.academy.researchers = 1
        b.academy.spent = 2
      }
    }
    if (zig) remoteMarkets(e.world!, x, sites)
    else for (const k of channels) remoteClients(x, sites, k)
    settle()
    return {
      opening,
      markets: sites.map((b) => b.serviceMarket),
      shops: sites.map((b) => b.businesses),
    }
  }
  const expected = run(ref, false)
  const result = run(w, true)
  expect(result).toEqual(expected)
  expect(
    result.markets[2]!['金融・保険'].clients!.foreignSales,
  ).toBeGreaterThan(0)
  expect(result.markets[3]!['金融・保険'].clients!.foreignSales).toBeUndefined()
  expect(result.markets[0]!.情報通信.clients!.telemetryBudget).toBeGreaterThan(
    0,
  )
  expect([...e.world!.counts.slice(154, 157)]).toEqual([1, 1, 1])
})

it('shares only propagation delays and refreshes access and site membership', () => {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1
  a.ownerId = 'f0'
  b.ownerId = 'f1'
  a.bodyId = 'earth'
  b.bodyId = 'moon'
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = 80
  withServiceRoutes(w, () => {
    const first = serviceRoutes([a, b], w)
    expect(first.links[1]).toBe(1)
    expect(first.links[5]).toBe(remoteRate(a, b, w.day))
    w.relations[key] = -100
    const next = serviceRoutes([b, a], w)
    expect(next.links[1]).toBe(0)
    expect(next.links[5]).toBe(first.links[5])
    expect([...serviceRoutes([a], w).links]).toEqual([1, 1])
    w.day += 30
    expect(serviceRoutes([a, b], w).links[5]).toBe(remoteRate(a, b, w.day))
  })
})
