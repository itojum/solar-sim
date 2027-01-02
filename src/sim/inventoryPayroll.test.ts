import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { coverInventoryPayroll, openBank, withLoanIndex } from './credit'
import { openBranches } from './firmBranches'
import { inventoryPayroll } from './inventoryPayroll'
import { cooperative, splitLot } from './plots'
import type { Business, World } from './types'

function shop(): Business {
  return {
    state: '稼働',
    rate: 1,
    profit: 5,
    stockChange: 10,
    reserves: 1,
    payroll: 4,
    revenue: 10,
    cost: 10,
    reason: '',
    losses: 0,
    turnoverTrend: 10,
    earningsTrend: 2,
  }
}
function fixture() {
  const bank = openBank()
  Object.assign(bank, { cash: 24, deposits: 100, equity: 40 })
  const budget = { finance: { cash: 19 }, trend: 100 }
  const bases = Object.fromEntries(
    ['a', 'b', 'c'].map((id) => [
      id,
      { id, ownerId: 'f', businesses: { factory: shop(), 商社: shop() } },
    ]),
  )
  return { factions: { f: { bank, budget } }, bases } as unknown as World
}
function clear(w: World, subsidy?: number) {
  const live = testEngine().world!
  const bases = Object.values(w.bases)
  withLoanIndex(() => {
    const { rows, positions, post } = inventoryPayroll(w, bases)
    const out = live.ledger(246, 3 + rows.length, (d) => {
      d.set([0, 0, rows.length])
      d.set(rows, 3)
      if (subsidy !== undefined)
        d[3 + positions.get(bases[0].businesses!.factory)!] = subsidy
    })
    post(out.subarray(3))
  })
  expect(live.counts[246]).toBe(1)
}
function reference(w: World) {
  withLoanIndex(() => {
    for (const b of Object.values(w.bases))
      coverInventoryPayroll(b, w.factions[b.ownerId])
  })
}

it('uses the posted subsidy and shares the remaining bank cash in site order', () => {
  const w = fixture(),
    ref = structuredClone(w)
  ref.bases.a.businesses!.factory.subsidy = 5
  reference(ref)
  clear(w, 5)
  // The preceding subsidy section owns the object writeback.
  w.bases.a.businesses!.factory.subsidy = 5
  expect(w).toStrictEqual(ref)
  expect(w.factions.f.bank!.book.map((l) => [l.base, l.balance])).toEqual([
    ['b', 4],
    ['c', 2],
  ])
  reference(ref)
  clear(w)
  expect(w).toStrictEqual(ref)
})

it.each([
  'crisis',
  'ordinary',
  'split',
  'loss',
  'revenue',
  'wages',
  'blockade',
])('matches the TS bridge rules for %s', (scenario) => {
  const w = fixture(),
    a = w.bases.a,
    shop = a.businesses!.factory,
    bank = w.factions.f.bank!
  if (scenario === 'crisis' || scenario === 'ordinary') {
    bank.crisis = scenario === 'crisis'
    bank.stress = 0.5
    bank.book.push({
      name: 'factory',
      base: 'a',
      principal: 1,
      balance: 1,
      missed: bank.crisis ? 1 : 0,
      cargo: bank.crisis,
      age: 0,
      rate: 0.1,
      stake: 0,
    })
  }
  if (scenario === 'split') {
    const p = cooperative(15)
    splitLot(p, '', 'operator', 2)
    a.plots = { factory: p }
  }
  if (scenario === 'loss') shop.profit = -1
  if (scenario === 'revenue') shop.revenue = 7.19
  if (scenario === 'wages') shop.arrears = 1
  if (scenario === 'blockade') a.blockade = 'f2'
  const ref = structuredClone(w)
  reference(ref)
  clear(w)
  expect(w).toStrictEqual(ref)
  expect(w.factions.f.bank!.book.some((l) => l.base === 'a' && l.bridge)).toBe(
    false,
  )
})

it('attributes regional loans to the actual borrower and blocks another claim for the same branch', () => {
  const w = fixture(),
    ref = structuredClone(w)
  for (const world of [w, ref]) {
    const site = world.bases.c
    for (const market of [world.bases.a, world.bases.b]) {
      openBranches(market, {
        byName: {
          factory: [{ site, shop: site.businesses!.factory, weight: 1 }],
        },
        books: market.businesses!,
        workplaces: [],
        order: [],
        firms: [],
        estates: {},
      })
    }
  }
  reference(ref)
  clear(w)
  expect(w).toStrictEqual(ref)
  expect(w.factions.f.bank!.book.map((l) => l.base)).toEqual(['c'])
  expect(w.bases.a.businesses!.factory.reserves).toBe(5)
})

it('skips all blocked workplaces without creating any loan or funding keys', () => {
  const w = fixture()
  for (const b of Object.values(w.bases)) b.blockade = 'f2'
  const { rows, positions } = inventoryPayroll(w, Object.values(w.bases))
  expect(rows).toEqual([])
  expect(positions.size).toBe(0)
})
