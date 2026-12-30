import { expect, it, vi } from 'vitest'
import { testEngine } from '../test/wasm'
import { coverInventoryPayroll, openBank, withLoanIndex } from './credit'
import { newLoan } from './loanRecord'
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

// The monthly Zig test checks these three approvals against the same
// inputs. Keep the projected bank totals separate from the live posting.
function projected(w: World) {
  const bases = Object.values(w.bases)
  const plan = inventoryPayroll(w, bases, true)
  const out = Float64Array.from(plan.rows)
  const forecasts = [[6, 4], [2, 2], [0, 0]]
  for (const [i, b] of bases.entries()) {
    const k = plan.positions.get(b.businesses!.factory)! - 2
    const [room, amount] = forecasts[i]
    out[k + 1] = room
    out[k + 17] = amount
    out[k + 18] = out[k + 3]
    out[k + 3] += amount
  }
  out[2] = 22
  out[4] = 6
  out[5] = 4
  out[10] = 15
  out[13] = 1
  return { plan, out }
}

it('includes the first occurrence of each paid workplace before the current stock change is known', () => {
  const w = fixture()
  const { a, b } = w.bases
  const first = a.businesses!.factory
  first.stockChange = undefined
  a.businesses!.second = { ...shop(), stockChange: -3 }
  a.businesses!.unpaid = { ...shop(), payroll: 0 }
  const { positions, rows } = inventoryPayroll(w, [a, a, b], true)
  expect([...positions.values()]).toEqual([16, 35, 54])
  expect(positions.get(first)).toBe(16)
  expect(positions.get(a.businesses!.second)).toBe(35)
  expect(positions.get(b.businesses!.factory)).toBe(54)
  expect(rows[18]).toBe(0)
  expect(rows).toHaveLength(14 + 3 * 19)
})

it('posts each forecast once in order and draws from the shared bank at the actual time of payment', () => {
  const w = fixture()
  const { plan, out } = projected(w)
  const ref = structuredClone(w)
  reference(ref)
  const loan = vi.fn(plan.forecast(out)!)
  const f = w.factions.f
  for (const b of Object.values(w.bases)) coverInventoryPayroll(b, f, loan)
  expect(loan.mock.results.map(result => result.value)).toEqual([4, 2, 0])
  expect(w).toStrictEqual(ref)
  for (const b of Object.values(w.bases)) coverInventoryPayroll(b, f, loan)
  expect(w).toStrictEqual(ref)
})

it.each([
  [23, [4], [4, undefined, undefined]],
  [26, [4, 4], [4, undefined, 0]],
  [20, [2], [undefined, undefined, 0]],
] as const)('uses unbound offers only as long as the bank still has enough cash (%i)', (cash, balances, accepted) => {
  const w = fixture()
  const { plan, out } = projected(w)
  const loan = vi.fn(plan.forecast(out)!)
  const f = w.factions.f
  f.bank!.cash = cash
  const ref = structuredClone(w)
  reference(ref)
  for (const b of Object.values(w.bases)) coverInventoryPayroll(b, f, loan)
  expect(w).toStrictEqual(ref)
  expect(f.bank!.book.map(l => l.balance)).toEqual(balances)
  expect(loan.mock.results.map(result => result.value)).toEqual(accepted)
})

it.each(['existing loan', 'subsidy', 'stock', 'crisis', 'split'])('rechecks a changed %s before paying another branch', scenario => {
  const w = fixture()
  const { plan, out } = projected(w)
  const loan = vi.fn(plan.forecast(out)!)
  const f = w.factions.f, a = w.bases.a
  const x = a.businesses!.factory
  if (scenario === 'existing loan') f.bank!.book.push(newLoan('factory', a.id, 1, 0.05, {}))
  if (scenario === 'subsidy') x.subsidy = 6
  if (scenario === 'stock') x.stockChange = 5
  if (scenario === 'crisis') {
    f.bank!.crisis = true
    x.losses = 1
  }
  if (scenario === 'split') {
    const p = cooperative(15)
    splitLot(p, '', 'operator', 2)
    a.plots = { factory: p }
  }
  const ref = structuredClone(w)
  reference(ref)
  for (const b of Object.values(w.bases)) coverInventoryPayroll(b, f, loan)
  expect(loan.mock.results[0].value).toBeUndefined()
  expect(f.bank!.book.some(l => l.base === a.id && l.bridge)).toBe(false)
  expect(w).toStrictEqual(ref)
})

it('drops the duplicate-loan rejection when the first branch no longer needs its forecast', () => {
  const w = fixture()
  const { a, b, c } = w.bases
  for (const market of [a, b]) {
    openBranches(market, {
      byName: { factory: [{ site: c, shop: c.businesses!.factory, weight: 1 }] },
      books: market.businesses!, workplaces: [], order: [], estates: {},
    })
  }
  const { plan, out } = projected(w)
  for (const market of [b, c]) {
    const pos = plan.positions.get(market.businesses!.factory)!
    out[pos - 1] = -2
    out[pos + 1] = 1
    out[pos + 15] = 0
  }
  a.businesses!.factory.subsidy = 6
  const loan = vi.fn(plan.forecast(out)!)
  for (const site of [a, b, c]) coverInventoryPayroll(site, w.factions.f, loan)
  expect(loan.mock.results.map(result => result.value)).toEqual([undefined, undefined, 0])
  expect(w.factions.f.bank!.book.map(l => [l.base, l.balance])).toEqual([['c', 4]])
  expect(b.businesses!.factory.reserves).toBe(5)
})

it('給与融資を前月の作業領域に直接記入し、未使用域と重複する借り手を除く', () => {
  const w = fixture()
  const { a, b } = w.bases
  const offices = [a, a, b]
  const ref = inventoryPayroll(w, offices, true)
  const memory = new Float64Array(ref.rows.length + 4).fill(-99)
  const plan = inventoryPayroll(w, offices, true, memory.subarray(2))
  expect(plan.rows).toBeInstanceOf(Float64Array)
  expect(Array.from(plan.rows)).toEqual(ref.rows)
  expect(plan.positions).toEqual(ref.positions)
  expect(memory[1]).toBe(-99)
  expect(memory.at(-2)).toBe(-99)
  expect(() => inventoryPayroll(w, offices, true, memory.subarray(5))).toThrow(RangeError)
})
