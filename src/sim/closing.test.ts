import { expect, it } from 'vitest'
import { workplaces, withWorkplaces } from './workplaces'
import { retainContract } from './contractWork'
import { clearRuins } from './industrialPolicy'
import { createWorld } from './index'
import { relationKey } from './core'
import {
  borrowForProject,
  financePurchase,
  purchaseRoom,
  openBank,
  projectCredit,
  withLoanIndex,
} from './credit'
import { tariff, withTariffBook } from './tariff'
import { manufacture } from './products'
import { factoryFor } from './factories'

it('keeps loans local, live and in ledger order across the indexing threshold', () => {
  const w = createWorld(2026)
  const { b0, b1 } = w.bases
  const f = w.factions[b0.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 4000
  const shop = '試験工場'
  withLoanIndex(() => {
    for (let i = 0; i < 24; i++) borrowForProject(b1, f, '工場' + i, 1)
    expect(projectCredit(b0, f, shop, true)).toBe(1000)
    borrowForProject(b1, f, shop, 5)
    expect(projectCredit(b0, f, shop, true)).toBe(1000)
    borrowForProject(b0, f, shop, 60)
    borrowForProject(b0, f, shop, 40)
    expect(bank.book).toHaveLength(26)
    expect(projectCredit(b1, f, shop, true)).toBe(995)
    expect(projectCredit(b0, f, shop, true)).toBe(900)
    bank.book[25].missed = 1
    expect(projectCredit(b0, f, shop, true)).toBe(0)
  })
  // A write-off between closings can replace a row without changing length.
  bank.book[25] = { ...bank.book[25], name: '別の工場' }
  withLoanIndex(() => expect(projectCredit(b0, f, shop, true)).toBe(1000))
})

it('tracks new port credit, arrears and replacement loans between markets', () => {
  const w = createWorld(2026)
  const { b0, b1 } = w.bases
  const f = w.factions[b0.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 4000
  for (let i = 0; i < 25; i++) borrowForProject(b1, f, '工場' + i, 1)
  withLoanIndex(() => {
    expect(purchaseRoom(f, b0)).toBe(1000)
    expect(financePurchase(f, b0, 100, w.day + 90)).toBe(true)
    expect(purchaseRoom(f, b0)).toBe(900)
    expect(financePurchase(f, b0, 20)).toBe(true)
    expect(bank.book).toHaveLength(26)
    expect(purchaseRoom(f, b0)).toBe(880)
    bank.book[25].missed = 1
    expect(purchaseRoom(f, b0)).toBe(0)
    expect(purchaseRoom(f, b1)).toBe(1000)
  })
  bank.book[25] = { ...bank.book[25], missed: 0, balance: 60 }
  withLoanIndex(() => expect(purchaseRoom(f, b0)).toBe(940))
})

it('shares only directional, item-specific duties within a single auction', () => {
  const w = createWorld(2026)
  w.unionLedger = undefined
  const key = relationKey('f0', 'f1')
  w.relations[key] = 20
  w.factions.f0.policy = '自由貿易'
  w.factions.f1.policy = '産業保護'
  const forward = tariff(w, 'f0', 'f1', 16)
  const reverse = tariff(w, 'f1', 'f0', 16)
  expect(forward).not.toBe(reverse)
  const other = structuredClone(w)
  other.relations[key] = -90
  withTariffBook(w, () => {
    for (let i = 0; i < 2; i++) {
      expect(tariff(w, 'f0', 'f1', 16)).toBe(forward)
      expect(tariff(w, 'f1', 'f0', 16)).toBe(reverse)
      expect(tariff(w, 'f0', 'f1', 37)).toBe(Infinity)
      expect(tariff(other, 'f0', 'f1', 16)).toBe(Infinity)
    }
  })
  w.relations[key] = -90
  expect(tariff(w, 'f0', 'f1', 16)).toBe(Infinity)
  withTariffBook(w, () => expect(tariff(w, 'f0', 'f1', 16)).toBe(Infinity))
})

it('clears idle capacity and allows the line to resume when prices recover', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  const p = b.plant!
  const i = 26
  expect(b.factories).toContain(factoryFor(i))
  // Isolate the price halt from suspensions during the initial settlement.
  const shop = b.businesses![factoryFor(i)!]
  shop.state = '稼働'
  shop.rate = 1
  shop.openings = shop.workers
  p.available![i] = p.plan![i] = 99
  p.price[i] = p.productionCost![i] * 0.01
  manufacture(b, f, p, false)
  expect(p.available![i]).toBe(0)
  expect(p.plan![i]).toBe(0)
  expect(p.halted![i]).toBe(true)
  expect(p.made[i]).toBe(0)
  p.price[i] = p.productionCost![i] * 2
  manufacture(b, f, p, false)
  expect(p.available![i]).toBeGreaterThan(0)
})

it('checks bilateral controls before sharing ordinary import duties, in either order', () => {
  const w = createWorld(2026)
  w.unionLedger = undefined
  const buyer = 'f0'
  const sellers = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7']
  const trust = [45, 44, 14, -25, -50, 75, 15]
  for (const [j, id] of sellers.entries()) {
    w.factions[id].overlordId = undefined
    w.relations[relationKey(id, buyer)] = trust[j]
  }
  w.factions[buyer].overlordId = undefined
  w.factions[buyer].policy = '産業保護'
  w.factions.f6.overlordId = buyer
  const reference = sellers.map((id) =>
    Array.from({ length: 40 }, (_, item) => tariff(w, id, buyer, item)),
  )
  expect(reference[0][37]).toBeGreaterThan(0)
  expect(reference[0][37]).toBeLessThan(1)
  expect(reference[1][37]).toBe(Infinity)
  expect(reference[2][21]).toBe(Infinity)
  expect(reference[3][15]).toBe(0.65)
  expect(reference[4][3]).toBe(Infinity)
  expect(reference[5][37]).toBe(0)
  expect(Number.isFinite(reference[6][21])).toBe(true)
  for (const order of [sellers, [...sellers].reverse()]) {
    withTariffBook(w, () => {
      for (const id of order)
        expect(
          Array.from({ length: 40 }, (_, item) => tariff(w, id, buyer, item)),
        ).toEqual(reference[sellers.indexOf(id)])
    })
  }
})

it('keeps live workplace order as contractors open and ruins disappear', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const name = factoryFor(15)!
  const shop = b.businesses![b.factories![0]]
  b.plots = {}
  const books = (b.businesses = { [name]: shop })
  withWorkplaces(() => {
    const first = workplaces(books)
    expect(workplaces(books)).toBe(first)
    retainContract(b, '建設', 10)
    expect(workplaces(books).map((x) => x.name)).toEqual([name, '建設'])
    shop.state = '閉鎖'
    shop.closedDay = w.day - 36500
    expect(workplaces(books)[0].shop.state).toBe('閉鎖')
    clearRuins(b, w.day)
    expect(workplaces(books).map((x) => x.name)).toEqual(['建設'])
  })
  books[name] = shop
  withWorkplaces(() => {
    expect(workplaces(books).map((x) => x.name)).toEqual(['建設', name])
  })
})

it('revalidates workplace identity and order between closings of equal size', () => {
  const { b0 } = createWorld(2026).bases
  const [a, b] = Object.values(b0.businesses!)
  const books: NonNullable<typeof b0.businesses> = { A: a, B: b }
  const rows = workplaces(books)
  expect(workplaces(books)).toBe(rows)
  books.A = b
  expect(workplaces(books)[0].shop).toBe(b)
  delete books.A
  books.A = a
  expect(workplaces(books).map((x) => x.name)).toEqual(['B', 'A'])
})
