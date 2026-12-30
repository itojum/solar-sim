import { expect, it, vi } from 'vitest'
import { testEngine } from '../test/wasm'
import { found } from './economy'
import { coldWorld, createWorld, step } from './index'
import { recruit } from './labor'
import { openDistrict } from './regionalProduction'
import { prepareRegionalFirms } from './regionalFirms'
import { layOutBusiness } from './shapes'
import { allocateSubsidies } from './subsidies'
import { subsidyMonth } from './subsidyMonth'
import type { Base, World } from './types'

// Exercise both paths on the same branch register. Restore the input
// contracts before posting the Zig results so missing writes are observable.
function compare(w: World, bases: Base[], branches: Base[] = []) {
  const live = testEngine().world!
  const { rows, positions, post } = subsidyMonth(w, bases)
  const firms = [...bases, ...branches].flatMap((b) =>
    Object.values(b.businesses ?? {}),
  )
  const opening = firms.map((x) => ({
    subsidy: x.subsidy,
    utility: x.utility,
    grant: x.grant,
  }))
  const countries = Object.values(w.factions)
  function snapshot() {
    return {
      sites: bases.map((b) => b.subsidy),
      firms: firms.map((x) => ({
        subsidy: x.subsidy,
        utility: x.utility,
        grant: x.grant,
      })),
      budgets: countries.map((f) => f.subsidyBudget),
      purposes: countries.map((f) =>
        Object.keys(f.subsidyBudget?.allocations ?? {}),
      ),
    }
  }
  allocateSubsidies(w, bases)
  const expected = snapshot()
  firms.forEach((x, i) => Object.assign(x, opening[i]))
  for (const b of bases) b.subsidy = -1
  for (const f of new Set(
    bases
      .filter((b) => b.status !== 'abandoned')
      .map((b) => w.factions[b.ownerId]),
  ))
    f.subsidyBudget = undefined
  const out = live
    .ledger(246, 3 + rows.length, (d) => {
      d.set([0, rows.length, 0])
      d.set(rows, 3)
    })
    .subarray(3)
  post(out)
  expect(snapshot()).toEqual(expected)
  for (const [shop, k] of positions) expect(out[k]).toBe(shop.subsidy)
  expect(live.counts[246]).toBe(1)
}
it('matches national opening output and priority tiers, including exhausted budgets and idle businesses', () => {
  const w = coldWorld(2026),
    b = w.bases.b0
  recruit(b, 1)
  b.plant!.made[0] = 1e6
  const c = structuredClone(b)
  c.id = 'other'
  Object.assign(b.businesses!.浄水施設, { profit: -1e10, reserves: 0 })
  Object.assign(c.businesses!.浄水施設, { profit: -2e10, reserves: 0 })
  b.labor!.unemployment = 0.22
  Object.assign(b.businesses!.製鋼所, {
    profit: -90,
    reserves: 0,
    payroll: 90,
    losses: 0,
  })
  const abandoned = structuredClone(c)
  abandoned.status = 'abandoned'
  compare(w, [c, b, abandoned])
  c.stock.water = 0
  compare(w, [b, c])
  expect(b.subsidy).toBe(0)
  expect(c.subsidy).toBeGreaterThan(0)
})
it('compares active national budgets and competing mandates in the same closing', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  b.status = 'stable'
  b.labor!.unemployment = 0
  const f = w.factions[b.ownerId]
  f.duties = {
    day: w.day,
    periods: 12,
    balance: 0,
    gdp: 1,
    capacity: [],
    demand: [],
    adjustment: [],
    dependency: [],
  }
  f.duties.dependency[15] = 1
  b.plant!.made[15] = 15
  for (const name of ['製鋼所', '造船所', 'ガラス工場']) {
    const x = b.businesses?.[name]
    if (x)
      Object.assign(x, {
        profit: -100,
        reserves: 0,
        losses: 0,
        revenue: 350,
        workers: 10,
        state: '稼働',
      })
  }
  compare(w, Object.values(w.bases))
  expect(f.subsidyBudget!.allocations).toHaveProperty('industry')
  b.status = 'settling'
  b.stability = 0
  f.budget!.stress = 1
  compare(w, [b])
})

function fixture() {
  const w = coldWorld(168),
    f = w.factions.f0
  f.budget = {
    ...f.budget,
    reserves: 1000,
    trend: 1e8,
    revenue: 1e7,
    stress: 0,
    debt: 0,
  } as NonNullable<typeof f.budget>
  const b = found(w, f, 'colony', 'moon', '新都', 100000)
  const x = layOutBusiness({
    workers: 10,
    wage: 0.5,
    profit: -10,
    payroll: 6,
    revenue: 5,
    rate: 0.2,
    state: '減産',
    reason: '赤字',
    losses: 8,
    reserves: 0,
  })
  b.businesses = { [b.facilities[0].type]: x }
  b.stock.water = 0
  b.plant!.price[0] = 10
  b.plant!.made[0] = 2
  b.plant!.used[0] = 100
  return { w, f, b, x }
}
it('shares utility cash, renews remote terms and observes expiry', () => {
  const { w, b, x } = fixture()
  b.distance = 721
  b.businesses![b.facilities[2].type] = layOutBusiness({ ...x })
  b.stock.energy = 0
  b.plant!.made[2] = 100
  b.plant!.price[2] = 10
  compare(w, [b])
  expect(x.utility?.paid).toBe(5)
  expect(x.utility?.until).toBe(w.day + 750)
  w.day += 30
  x.profit = -2
  x.reserves = 10
  compare(w, [b])
  w.day += 720
  compare(w, [b])
  expect(x.grant).toBeUndefined()
})
it('records each branch share without extending a regional obligation', () => {
  const { w, f, b, x } = fixture()
  f.budget!.reserves = 1e6
  const a = found(w, f, 'colony', 'moon', '隣町', 100000)
  const name = b.facilities[0].type,
    y = layOutBusiness({ ...x })
  a.businesses = { [name]: y }
  a.stock.water = 0
  const { market } = openDistrict([b, a])
  prepareRegionalFirms(market, [b, a])
  market.plant!.made[0] = 10
  market.plant!.price[0] = 10
  compare(w, [market], [b, a])
  expect(x.utility!.paid + y.utility!.paid).toBeCloseTo(20)
})

it('matches emergency operation, timely combined arrivals and a standby bridge', () => {
  const { w, b, x } = fixture()
  b.plant!.made[0] = 0.2
  compare(w, [b])
  expect(x.utility!.kind).toBe('臨時公営')
  const need = x.utility!.requirement
  b.stock.water = 0.6 * need
  b.reserves.water = 10 * need
  const a = { from: 'moon', to: 'moon', arrive: w.day + 14 }
  const cargo = {
    kind: 'cargo',
    targetId: b.id,
    cargo: { water: 0.6 * need },
    route: a,
  }
  w.ships = { s1: cargo, s2: { ...cargo } } as unknown as World['ships']
  compare(w, [b])
  expect(x.grant).toBeUndefined()
  a.arrive += 10
  compare(w, [b])
  expect(x.grant?.reason).toBe('待機')
  expect(x.utility!.next).toBe(a.arrive)
})

// Feed the same Zig allocator used by the monthly batch. The first firm
// reaches its current profit only inside the production kernel.
function earlyClosing() {
  const { w, b, f, x } = fixture()
  x.losses = 0
  b.status = 'stable'
  f.budget!.trend = 50000
  b.factories = ['製鋼所', 'ガラス工場']
  const steel = layOutBusiness({ ...x, profit: 1, revenue: 0 })
  const glass = layOutBusiness({ ...x, profit: -100, revenue: 300 })
  Object.assign(b.businesses!, { 製鋼所: steel, ガラス工場: glass })
  const grants = subsidyMonth(w, [b], true)
  const k = grants.positions.get(steel)!
  const out = testEngine().world!.ledger(246, 3 + grants.rows.length, (row) => {
    row.set([0, grants.rows.length, 0])
    row.set(grants.rows, 3)
    row[3 + k + 4] = -100
    row[3 + k + 7] = 300
  }).subarray(3)
  steel.profit = -100
  steel.revenue = 300
  const plan = grants.forecast(out)
  const claim = vi.spyOn(plan, 'claim')
  const settle = vi.spyOn(plan, 'settle')
  function snapshot() {
    return {
      site: b.subsidy,
      firms: [x.subsidy, steel.subsidy, glass.subsidy],
      purposes: Object.keys(f.subsidyBudget!.allocations!),
      budget: f.subsidyBudget,
    }
  }
  function close(direct: boolean) {
    allocateSubsidies(w, [b], plan)
    expect(settle).toHaveReturnedWith(direct)
    const actual = snapshot()
    allocateSubsidies(w, [b])
    expect(actual).toStrictEqual(snapshot())
  }
  return { w, b, f, x, steel, glass, claim, plan, close }
}

it('当期の工場損益と公共施設を含む全申請が一致した国だけZigの配分を使う', () => {
  const { w, f, claim, plan, close } = earlyClosing()
  close(true)
  expect(claim.mock.results.map((r) => r.value)).toEqual([true, true, true])
  expect(f.subsidyBudget!.requested).toBeGreaterThan(f.subsidyBudget!.limit)
  expect(plan.begin(w)).toBe(false)
})

it('一つの工場で現金が変われば他の有効な申請を保ちつつ国全体を再配分する', () => {
  const { steel, glass, claim, close } = earlyClosing()
  steel.reserves = 100
  close(false)
  expect(claim.mock.results.map((r) => r.value)).toEqual([true, false, true])
  expect(glass.subsidy!).toBeGreaterThan(steel.subsidy!)
})

it('同額の申請の並べ替え、撤回、国の上限の変更で以前の配分を使わない', () => {
  const order = earlyClosing()
  order.b.factories!.reverse()
  order.close(false)
  const removed = earlyClosing()
  removed.glass.state = '閉鎖'
  removed.close(false)
  expect(removed.glass.subsidy).toBe(0)
  const limit = earlyClosing()
  limit.f.budget!.trend /= 2
  limit.close(false)
})

it('予測後に公共契約が必要になったら現物の供給量に基づき一度だけ支払う', () => {
  const { w, b, x, f, plan, claim } = earlyClosing()
  x.losses = 8
  allocateSubsidies(w, [b], plan)
  expect(plan.settle).toHaveReturnedWith(false)
  expect(claim).toHaveBeenCalledTimes(2)
  expect(x.utility?.paid).toBe(10)
  expect(f.subsidyBudget!.allocations!.public).toBe(10)
  expect(b.subsidy).toBeCloseTo(f.subsidyBudget!.paid)
})

it('国別補助金の申請を前月の作業領域へ直接記入し、台帳の境界を守る', () => {
  const w = coldWorld(0)
  const offices = Object.values(w.bases)
  const ref = subsidyMonth(w, offices, true)
  const memory = new Float64Array(ref.rows.length + 4).fill(-99)
  const plan = subsidyMonth(w, offices, true, memory.subarray(2))
  expect(plan.rows).toBeInstanceOf(Float64Array)
  expect(Array.from(plan.rows)).toEqual(Array.from(Float64Array.from(ref.rows)))
  expect(plan.positions).toEqual(ref.positions)
  expect(memory[1]).toBe(-99)
  expect(memory.at(-2)).toBe(-99)
  expect(() => subsidyMonth(w, offices, true, memory.subarray(5))).toThrow(RangeError)
})
