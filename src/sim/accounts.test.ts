import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { relationKey, YEAR } from './core'
import { tariff } from './tariff'
import { OrderBook } from './orderBook'
import type { Port } from './portQuotes'
import {
  bookSale,
  closeAccounts,
  gdpSnapshot,
  initializeAccounts,
  openSalesPorts,
  postMonthlySales,
  recordDelivery,
} from './accounts'
import { closeBudget, fiscalSnapshot } from './budget'

it('credits the importing treasury once and adds only the margin on sales to value added', () => {
  const w = createWorld(23),
    seller = w.bases.b0,
    buyer = w.bases.b1
  w.relations[relationKey('f0', 'f1')] = 40
  const rate = tariff(w, 'f0', 'f1', 21)
  expect(rate).toBeGreaterThan(0)
  expect(Number.isFinite(rate)).toBe(true)
  bookSale(w, seller, buyer, 21, 100, 12, 800)
  closeAccounts(w)
  closeBudget(w)
  const a = w.factions.f1.accounts!,
    b = w.factions.f1.budget!
  expect(a.imports).toBeCloseTo((1200 * YEAR) / 30)
  expect(a.imports).toBe(w.factions.f0.accounts!.exports)
  // The buyer gains the local price over the invoice and the duty, not 1200.
  const margin = 100 * buyer.plant!.price[21] - 1200 * (1 + rate)
  expect(a.gdp).toBeCloseTo((margin * YEAR) / 30)
  expect(b.customs).toBeCloseTo(a.imports * rate)
  expect((b.customs * 30) / YEAR).toBeCloseTo(w.deals![0].tariff)
  // The receipt enters the treasury once; whatever leaves it is recorded.
  expect(b.revenue).toBeCloseTo(b.customs)
  expect(b.reserves - b.debt).toBeCloseTo(
    1200 * rate - (b.spending * 30) / YEAR,
  )
  expect(fiscalSnapshot(w)!.f1[3]).toBe(b.customs)
  closeAccounts(w)
  expect(w.factions.f1.accounts!.customs).toBe(0)
})
it('respects domestic trade, trade agreements, export controls and embargoes', () => {
  const w = createWorld(45),
    k = relationKey('f0', 'f1')
  expect(tariff(w, 'f0', 'f0', 38)).toBe(0)
  w.relations[k] = 66
  expect(tariff(w, 'f0', 'f1', 21)).toBeGreaterThan(0)
  w.relations[k] = -25
  expect(tariff(w, 'f0', 'f1', 21)).toBe(Infinity)
  expect(tariff(w, 'f0', 'f1', 3)).toBe(0.65)
  expect(tariff(w, 'f0', 'f1', 30)).toBe(0.65)
  w.relations[k] = -60
  expect(tariff(w, 'f0', 'f1', 3)).toBe(Infinity)
})
// In seed 3 a state builds an expedition ship for another one.
it.each([2026, 3])(
  'adds GDP from the same base ledgers, and reconciles debt and reserves every period (seed %i)',
  (seed) => {
    const w = createWorld(seed)
    const net: Record<string, number> = {}
    for (let i = 1; i <= 720; i++) {
      step(w)
      if (i % 30) continue
      for (const f of Object.values(w.factions)) {
        const b = f.budget!,
          a = f.accounts!
        expect(a.gdp).toBeCloseTo(a.gross - a.intermediate, 3)
        net[f.id] = (net[f.id] ?? 0) + ((b.revenue - b.spending) * 30) / YEAR
        // The station ferry leaves after the closing. Its bill is already paid
        // and enters next month's spending. Ship sales enter the revenue likewise.
        expect(
          b.reserves + (f.settlementBill ?? 0) - (f.yardReceipts ?? 0) - b.debt,
        ).toBeCloseTo(net[f.id], 3)
      }
      for (const key of ['real', 'gdp'] as const) {
        const { nation, body, base } = gdpSnapshot(w, key)!
        const total = (m: Record<string, number>) =>
          Object.values(m).reduce((x, y) => x + y, 0)
        expect(total(nation)).toBeCloseTo(total(body), 3)
        expect(total(nation)).toBeCloseTo(total(base), 3)
      }
    }
    expect(w.deals!.length).toBeGreaterThan(0)
    expect(w.deals!.some((d) => d.tariff > 0 && d.seller !== d.buyer)).toBe(
      true,
    )
  },
)
it('initializes old inventories once without overwriting saved accounts', () => {
  const w = createWorld(1),
    b = w.bases.b0
  delete b.plant
  delete b.meter
  initializeAccounts(w)
  b.plant!.stock[21] = 123
  initializeAccounts(w)
  expect(b.plant!.stock[21]).toBe(123)
})
it('reduces principal after sustained insolvency without booking revenue', () => {
  const w = createWorld(998)
  closeAccounts(w)
  const f = w.factions.f0
  f.accounts!.gdp = 100
  closeBudget(w)
  Object.assign(f.budget!, { debt: 1000, reserves: 0, stress: 0 })
  for (let i = 1; i < 12; i++) {
    w.day += 30
    closeBudget(w)
    expect(f.budget!.balance).toBeLessThan(0)
    expect(f.budget!.stress).toBe(i)
    expect(f.budget!.writeOff).toBe(0)
  }
  w.day += 30
  closeBudget(w)
  expect(f.budget!.writeOff).toBeGreaterThan(880)
  expect(f.budget!.debt).toBeCloseTo(120)
  expect(f.budget!.revenue).toBeLessThan(100)
})
it('retains international totals when the latest receipts expire, excluding failed and internal transfers', () => {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  w.relations[relationKey(a.ownerId, b.ownerId)] = 80
  for (let i = 0; i < 82; i++) bookSale(w, a, b, 0, 2, 3, 0)
  bookSale(w, a, b, 0, 0, 3, 0)
  bookSale(w, a, a, 0, 1, 3, 0)
  expect(w.deals).toHaveLength(80)
  for (const id of [b.id, b.bodyId, b.ownerId])
    expect(w.tradeRecord!.imports[id]).toEqual({
      count: 82,
      amount: 492,
      last: w.day,
    })
  expect(w.tradeRecord!.exports[a.ownerId]).toEqual(
    w.tradeRecord!.imports[b.ownerId],
  )
})

it('posts more than one Wasm buffer of domestic and foreign sales in delivery order', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(23)
  w.relations[relationKey('f0', 'f1')] = 40
  bookSale(w, w.bases.b0, w.bases.b1, 21, 100, 12, 800)
  const d = w.unposted![0]
  w.unposted = Array.from({ length: 1025 }, (_, i) => ({
    ...d,
    buyer: i % 3 ? d.buyer : d.seller,
    haulage: { owner: 'f1', amount: 0.77 },
  }))
  const ref = structuredClone(w)
  closeAccounts(ref)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  closeAccounts(w)
  expect(e.world!.counts[32]).toBe(2)
  expect(e.world!.counts[120]).toBe(1)
  expect(e.world!.counts[121]).toBe(1)
  expect(w.chain).toEqual(ref.chain)
  for (const id of ['f0', 'f1'])
    expect(w.factions[id].accounts).toEqual(ref.factions[id].accounts)
  expect(w.bodyAccounts).toEqual(ref.bodyAccounts)
  expect(w.bases.b1.accounts).toEqual(ref.bases.b1.accounts)
  expect(w.unposted).toEqual([])
})

it('quotes local basic supplies with delivered freight in a single Wasm pass', async () => {
  const { testEngine } = await import('../test/wasm')
  const { basicPrices } = await import('./closingWasm')
  const { regionalPrice } = await import('./regionalPrice')
  const { products } = await import('./products')
  const { resources } = await import('./core')
  const w = createWorld(23)
  const sites = [w.bases.b0, w.bases.b1]
  const expected = sites.map((b, j) => {
    const p = b.plant!
    b.stock[resources[0]] = 2 * j
    b.reserves[resources[0]] = 16
    p.stockFreight = [3]
    p.freight = [2]
    p.price[0] = 7
    p.deliveries = [{ share: 0.1, net: 4 }]
    p.lastBasicCost = [5]
    const copy = structuredClone(p)
    copy.stock[0] = b.stock[resources[0]]
    copy.target[0] = 12
    return regionalPrice(
      copy,
      0,
      products[0].price * (w.factions[b.ownerId].priceTerms?.index ?? 1),
    )
  })
  const live = testEngine().world!
  basicPrices(live, w, sites)
  expect(live.counts[122]).toBe(1)
  expect(sites.map((b) => b.plant!.price[0])).toEqual(expected)
  expect(sites.map((b) => b.plant!.freight![0])).toEqual([0, 3])
})

it('counts the original exporter on delivery and starts a fresh ledger after replacement', () => {
  const w = createWorld(2026)
  const a = w.bases.b0, b = w.bases.b1, c = w.bases.b2
  w.relations[relationKey(a.ownerId, b.ownerId)] = 80
  w.relations[relationKey(c.ownerId, b.ownerId)] = 80
  bookSale(w, a, b, 0, 2, 3, 0)
  bookSale(w, a, b, 0, 1, 2, 0, c.ownerId)
  const old = w.tradeRecord!
  expect(old.exports[a.ownerId].amount).toBe(6)
  expect(old.exports[c.ownerId].amount).toBe(2)
  expect(old.exports[a.id].amount).toBe(8)
  w.tradeRecord = { since: w.day, imports: {}, exports: {} }
  bookSale(w, a, b, 0, 3, 3, 0, c.ownerId)
  expect(w.tradeRecord.imports[b.id].amount).toBe(9)
  expect(w.tradeRecord.exports[c.ownerId].count).toBe(1)
  expect(old.exports[a.id].amount).toBe(8)
})

it('reuses only private receipts when foreign and domestic payments alternate', () => {
  const w = createWorld(23)
  const { b0: seller, b1: foreign } = w.bases
  function sell(price: number) {
    postMonthlySales(w, () => {
      for (let i = 0; i < 100; i++) {
        bookSale(w, seller, foreign, 21, 1, price + i, 1)
        bookSale(w, seller, seller, 21, 1, price + i, 1)
      }
      closeAccounts(w)
    })
  }
  sell(10)
  const previous = w.deals!.slice()
  const copy = structuredClone(previous)
  sell(20)
  sell(30)
  expect(previous).toEqual(copy)
  expect(w.deals).toHaveLength(80)
  expect(w.deals![0].value).toBe(50)
  expect(w.deals![79].value).toBe(129)
})

it('posts indexed sales in receipt order alongside earlier and third-party contracts', () => {
  const w = createWorld(2026)
  const plain = structuredClone(w)
  function run(world: typeof w, indexed: boolean) {
    const a = world.bases.b0 as Port, b = world.bases.b1 as Port
    const other = world.bases.b2.ownerId
    const book = OrderBook.begin(world)
    const seller = book.at(a), buyer = book.at(b)
    world.relations[relationKey(other, b.ownerId)] = 80
    bookSale(world, a, b, 15, 1, 75, 10, other)
    postMonthlySales(world, () => {
      if (indexed) openSalesPorts(world, [b, a], book)
      expect(seller.posting).toBe(indexed ? 1 : -1)
      for (let j = 0; j < 3; j++) {
        recordDelivery(world, a, b, 15, {
          sourceSlot: seller.posting, targetSlot: buyer.posting,
          quantity: 1 + j, unitPrice: 60 + j, cost: 55, shipping: 2,
          seller: j === 1 ? other : a.ownerId,
        }, false, 0, 0.05)
        expect(world.unposted!.at(-1)).not.toHaveProperty('sourceSlot')
      }
      bookSale(world, b, a, 15, 1, 90, 5)
      closeAccounts(world)
    })
    expect(seller.posting).toBe(-1)
    return {
      totals: world.tradeRecord, feed: world.deals, bodies: world.bodyAccounts,
      sites: [a.accounts, b.accounts], cash: [a.merchants, b.merchants],
      offices: [a.office, b.office],
      nations: Object.values(world.factions).map(f => [f.accounts, f.tradeProfit]),
    }
  }
  expect(run(w, true)).toEqual(run(plain, false))
})
