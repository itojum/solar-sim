import { expect, it } from 'vitest'
import { marketEngine } from '../test/wasm'
import { capitalLedger } from './capital'
import { openBank } from './credit'
import { openBranches } from './firmBranches'
import { gradeWords } from './lotGrade'
import { balanceLink, prepareRenewal, renewalWords } from './monthlyRenewal'
import { addedLines } from './pitLines'
import { replacementDesk } from './process'
import type { Base, Business, Faction } from './types'

type Finance = 'off' | 'cash' | 'loan' | 'shortfall'
function market(pooled: boolean, mode: Finance = 'off') {
  function shop(reserves: number): Business {
    return {
      reserves,
      state: '稼働',
      rate: 1,
      losses: 0,
      profit: 0,
      reason: '',
      payroll: 1,
      workers: 3,
      revenue: 10,
      cost: 3,
    }
  }
  const books = { 製鋼所: shop(100), 情報通信: shop(60) }
  const market = {
    damage: 0.1,
    industry: 10,
    factories: ['製鋼所'],
    businesses: books,
    equipment: {
      製鋼所: { levels: { automation: 3 } },
      情報通信: { levels: { automation: 5 } },
    },
    plant: {
      price: Array(40).fill(1),
      salePrice: Array(40).fill(1),
      privateOrders: 4,
    },
  } as unknown as Base
  const a = pooled
    ? ({
        industry: 2,
        damage: 0.15,
        businesses: { 製鋼所: shop(80), 情報通信: shop(60) },
      } as unknown as Base)
    : market
  const b = {
    industry: 6,
    damage: 0,
    businesses: { 製鋼所: shop(20) },
  } as unknown as Base
  const mine = a.businesses!.製鋼所
  mine.pit = { units: 2, value: 8 }
  mine.capitalBase = 99.8
  mine.originalBase = 100
  const opening = capitalLedger(a)
  opening.pending = 3
  opening.stock = 19
  if (pooled) {
    const worn = b.businesses!.製鋼所
    worn.originalBase = 100
    worn.capitalBase = 80
    worn.pit = { units: 0.3, value: 2 }
    openBranches(market, {
      books,
      estates: {},
      workplaces: [],
      order: Object.keys(books),
      byName: {
        製鋼所: [
          { shop: mine, site: a, weight: 0.25 },
          { shop: worn, site: b, weight: 0.75 },
        ],
        情報通信: [{ shop: a.businesses!.情報通信, site: a, weight: 1 }],
      },
    })
  }
  const desk = replacementDesk()
  const bank = openBank()
  bank.cash = bank.equity = 100
  const f =
    mode === 'loan' || mode === 'shortfall' ? ({ bank } as Faction) : undefined
  if (mode !== 'off') {
    a.id = 'payer'
    for (const name of Object.keys(books)) {
      Object.assign(market.businesses![name], { openings: 100, wage: 1 })
      a.businesses![name].earningsTrend = 3
    }
    a.businesses!.情報通信.robots = { units: 0.01, value: 0.04, share: 0.03 }
  }
  desk.order(market, 100, Infinity, f)
  // An earlier market may have drawn almost all of the available cash.
  if (mode === 'shortfall') bank.cash = 0.01
  return { market, desk, sites: pooled ? [a, b] : [a], f }
}

const cases = [false, true].flatMap((pooled) =>
  (['off', 'cash', 'loan', 'shortfall'] as const).map((mode) => ({
    pooled,
    mode,
  })),
)
it.each(cases)(
  'posts machinery, networks, routine purchases and robots to shops (pooled $pooled, robots $mode)',
  ({ pooled, mode }) => {
    const { production } = marketEngine()
    const { market: b, sites, desk, f } = market(pooled, mode)
    const reference = market(pooled, mode)
    const shops = pooled ? 3 : 2
    const limit = renewalWords(1, sites.length, shops)
    production.begin(1, 1, gradeWords + limit)
    const block = production.area(0)
    const m = block.clearing!
    m.values[0] = 1
    m.values[2] = -1
    block.prices.base.fill(1)
    const r = block.production
    r.price.fill(1)
    r.exFreight.fill(1)
    r.orders.set(desk.budget)
    block.demand.replacements.set(desk.budget)
    for (let i = 5; i < 40; i++)
      r.stock[i] = desk.budget[i] * (i % 2 ? 0.73 : 0.44)
    m.sections[0] = gradeWords
    production.allocate(gradeWords).fill(0)
    const batch = prepareRenewal(b, desk, production)
    expect(batch.data.length).toBeLessThanOrEqual(limit)
    m.sections[3] = batch.data.length
    production.run()

    reference.desk.delivered.set(m.filled)
    reference.desk.settle(reference.market, reference.f)
    const cash = batch.cash(sites[0].businesses!.製鋼所)
    const forecast = batch.data[cash]
    desk.delivered.set(m.filled)
    desk.settle(b, f)
    if (mode === 'shortfall') {
      expect(f!.bank!.loans).toBe(0.01)
      expect(batch.data[cash]).toBeLessThan(forecast)
    } else expect(batch.data[cash]).toBe(forecast)
    if (mode === 'loan') expect(f!.bank!.book.length).toBe(2)
    if (mode !== 'off')
      expect(sites[0].businesses!.製鋼所.robots!.units).toBeGreaterThan(0)
    expect(f).toEqual(reference.f)
    expect(b.plant!.privateOrders).toBeGreaterThan(4)
    expect(b).toEqual(reference.market)
    expect(sites).toEqual(reference.sites)
    expect(sites[0].capital!.pending).toBe(3)
    expect(sites[0].businesses!.製鋼所.pit!.pooled).toBe(true)
    for (const site of sites)
      for (const shop of Object.values(site.businesses!)) {
        expect(batch.data[batch.expansion(shop)]).toBe(addedLines(site, shop))
        expect(balanceLink(batch.expansion(shop))).toBe(batch.cash(shop))
        expect(batch.data[batch.cash(shop)]).toBe(shop.reserves)
      }
    desk.order(b, 100)
    expect(batch.cash(sites[0].businesses!.製鋼所)).toBe(-1)
    expect(balanceLink(-1)).toBe(-1)
    expect(batch.expansion(sites[0].businesses!.製鋼所)).toBe(-1)
  },
)

it('drops pending renewal postings when the desk takes new orders on a TS close', () => {
  const { market: b, desk } = market(false)
  const reference = market(false)
  const memory = {
    allocate: (words: number) => new Float64Array(words),
  } as Parameters<typeof prepareRenewal>[2]
  const batch = prepareRenewal(b, desk, memory)
  batch.data.fill(NaN)
  desk.order(b, 100)
  desk.delivered.fill(0.5)
  reference.desk.delivered.fill(0.5)
  desk.settle(b)
  reference.desk.settle(reference.market)
  expect(b).toEqual(reference.market)
})
