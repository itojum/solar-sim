import { baseRent } from './housing'
import { expect, it } from 'vitest'
import { bookSale, closeAccounts } from './accounts'
import { settleContract } from './commerce'
import { chainOf, realPrices, tradeIndex } from './chain'
import { relationKey } from './core'
import { createWorld, step } from './index'
import { bookMargins, tradeMargins } from './tradeMargin'
import { consumerIndex } from './cpi'
import type { Ship } from './types'

function pair() {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = Object.values(w.bases).find((x) => x.ownerId !== a.ownerId)!
  w.unposted = []
  w.relations[relationKey(a.ownerId, b.ownerId)] = 40
  a.plant!.price[21] = 10
  b.plant!.price[21] = 20
  closeAccounts(w)
  const gdp = (id: string) => w.factions[id].accounts!.gdp
  return { w, a, b, before: [gdp(a.ownerId), gdp(b.ownerId)], gdp }
}
const annual = 365.2425 / 30

it('credits each side with its margin and leaves the duty and the goods out', () => {
  const { w, a, b, before, gdp } = pair()
  bookSale(w, a, b, 21, 5, 16, 60, a.ownerId, 0, 0, undefined, 1, 50, 4)
  const d = w.unposted![0]
  closeAccounts(w)
  // Sold for 80, the goods were worth 50 at the port and the voyage burnt 4.
  expect(gdp(a.ownerId) - before[0]).toBeCloseTo((80 - 50 - 4) * annual, 3)
  // Worth 100 to the buyer, who also paid the duty.
  expect(gdp(b.ownerId) - before[1]).toBeCloseTo(
    (100 - 80 - d.tariff) * annual,
    3,
  )
  const x = w.factions[a.ownerId].accounts!
  expect(x.gdp).toBeCloseTo(x.gross - x.intermediate, 3)
  expect(x.tradeOutput! - x.tradeInputs!).toBeCloseTo(26 * annual, 6)
})

it('revalues receipts after a price change even at the same simulation date', () => {
  const { w, a, b } = pair()
  for (const n of [5, 3])
    bookSale(w, a, b, 21, n, 16, 60, a.ownerId, 0, 0, undefined, 1, n * 10)
  const p = a.plant!
  const chain = chainOf(w)
  const before = consumerIndex(a)
  for (const factor of [1, 2]) {
    p.price[3] *= factor
    if (factor === 2) expect(consumerIndex(a)).not.toBe(before)
    let expected = chain.volume[tradeIndex]
    for (const d of w.unposted!) {
      const m = tradeMargins(d)
      expected += ((m.seller - m.inputs) * 100) / consumerIndex(a)
      expected += (m.importer * 100) / consumerIndex(b)
    }
    bookMargins(w, realPrices(w))
    expect(chain.volume[tradeIndex]).toBe(expected)
  }
})

it('moves the haulage fee from the seller to the carrier without adding to the world', () => {
  const base = { goodsCr: 50, materialsCr: 4, value: 80, tariff: 0 }
  const net = (d: object) => {
    const m = tradeMargins(d as Parameters<typeof tradeMargins>[0])
    return m.seller - m.inputs + m.importer + m.carrier
  }
  expect(net({ ...base, haulage: { owner: 'f1', amount: 7 } })).toBeCloseTo(
    net(base),
  )
})

it('books lost cargo as a loss, including contracts from older saves', () => {
  const { w, a, b, before, gdp } = pair()
  const contract = {
    item: 21,
    quantity: 5,
    unitPrice: 16,
    cost: 60,
    procurement: 45,
    seller: a.ownerId,
    buyer: b.ownerId,
  }
  settleContract(
    w,
    { originId: a.id, targetId: b.id, ownerId: a.ownerId, contract } as Ship,
    false,
  )
  closeAccounts(w)
  expect(gdp(a.ownerId) - before[0]).toBeCloseTo(-60 * annual, 3)
  expect(gdp(b.ownerId)).toBeCloseTo(before[1], 3)
})

it('extends the chain of an older save at the opening price level', () => {
  const w = createWorld(5)
  for (let i = 0; i < 400; i++) step(w)
  const c = w.chain!
  for (const list of [c.price, c.volume, c.value]) list.length = tradeIndex
  expect(realPrices(w).trade).toBeCloseTo(1)
  expect(realPrices(w).infrastructure).toBeCloseTo(0.004, 6)
  expect(realPrices(w).housing).toBeCloseTo(baseRent, 8)
  expect(chainOf(w).volume).toHaveLength(tradeIndex + 3)
  for (let i = 0; i < 30; i++) step(w)
  for (const f of Object.values(w.factions))
    expect(Number.isFinite(f.accounts!.real)).toBe(true)
})

it('posts third-party haulage once and resets the aggregate columns on reclose', () => {
  const { w, a, b } = pair()
  const carrier = Object.values(w.factions).find(
    (f) => f.id !== a.ownerId && f.id !== b.ownerId,
  )!
  const buyer = w.factions[b.ownerId]
  const imports = buyer.accounts!.imports
  const exports = w.factions[a.ownerId].accounts!.exports
  bookSale(w, a, b, 21, 5, 16, 60, a.ownerId, 0, 0, undefined, 1, 50, 4)
  const sale = w.unposted![0]
  sale.haulage = { owner: carrier.id, amount: 7 }
  closeAccounts(w)
  expect(carrier.accounts!.profit).toBe(7 * annual)
  expect(carrier.accounts!.tradeOutput).toBe(7 * annual)
  expect(b.accounts!.profit).toBe(7 * annual)
  expect(w.bodyAccounts![b.bodyId].profit).toBe(
    7 * annual + (a.bodyId === b.bodyId ? sale.profit * annual : 0),
  )
  expect(buyer.accounts!.imports).toBe(imports + sale.value * annual)
  expect(buyer.accounts!.customs).toBe(sale.tariff * annual)
  expect(w.factions[a.ownerId].accounts!.exports).toBe(exports + sale.value * annual)
  closeAccounts(w)
  expect(carrier.accounts!.profit).toBe(0)
  expect(buyer.accounts!.customs).toBe(0)
  expect(buyer.accounts!.incoming[21]).toBe(0)
})

it('publishes plain independent statements even without receipts', () => {
  const { w, a, b } = pair()
  const nation = w.factions[a.ownerId]
  const before = nation.accounts!
  const saved = structuredClone(before)
  bookSale(w, a, b, 21, 5, 16, 60, a.ownerId, 0, 0, undefined, 1, 50, 4)
  closeAccounts(w)
  expect(before).toEqual(saved)
  for (const account of [nation.accounts!, w.bodyAccounts![a.bodyId]]) {
    expect(account.exports).toBeGreaterThan(0)
    expect(Object.getOwnPropertyDescriptor(account, 'exports')?.value).toBe(account.exports)
    expect(Object.getOwnPropertySymbols(account)).toHaveLength(0)
  }
  const restored = structuredClone(w)
  closeAccounts(w)
  closeAccounts(restored)
  expect(nation.accounts!).toEqual(restored.factions[a.ownerId].accounts)
  expect(w.bodyAccounts).toEqual(restored.bodyAccounts)
  expect(nation.accounts!.residents).toBeGreaterThan(0)
  expect(nation.accounts!.gdp).toBe(saved.gdp)
  expect(nation.accounts!.tradeOutput).toBeUndefined()
})
