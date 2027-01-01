import { relationKey } from './core'
import { expect, it } from 'vitest'
import { createWorld } from './index'
import { limitPayrollGrowth } from './labor'
import { reviewClosures } from './business'
import { sellOutput } from './sales'
import { layOutBusiness } from './shapes'
import { workout } from './credit'
import { investor } from './investment'
import {
  merchantFlow,
  payOffice,
  planOffice,
  procurementShare,
} from './merchantOffice'
import { reviewServices } from './services'
import type { Business } from './types'

function setup(key?: string) {
  const w = createWorld(42),
    b = w.bases.b0
  // Isolate the legacy single-sponsor cases from the new funding sources.
  w.bases = { [b.id]: b }
  const host = w.factions[b.ownerId]
  host.bank = undefined
  host.bilateral = {}
  if (host.budget?.finance) host.budget.finance.cash = 0
  for (const group of b.households!.groups) group.reserveTarget = 1e15
  const name = key ?? b.facilities[3].type
  const x: Business = {
    state: '休止',
    rate: 0,
    profit: -1,
    losses: 12,
    reason: '',
    reserves: 2,
    arrears: 12,
    delinquent: 12,
    capacity: 36,
    workers: 0,
    investor: '出資者',
  }
  const owner: Business = {
    state: '稼働',
    rate: 1,
    profit: 5,
    losses: 0,
    reason: '',
    reserves: 100,
    capacity: 20,
  }
  b.businesses = { [name]: x, 出資者: owner }
  const p = b.plant!
  p.price[3] = 10
  p.unitCost![3] = 1
  p.used[3] = 5
  p.available![3] = 5
  const savings = () => b.households!.groups.reduce((s, g) => s + g.savings, 0)
  return { w, b, x, name, p, owner, savings }
}

it('funds the full wage gap and working buffer, without creating workers or repeat payments', () => {
  const { w, b, x, owner, savings } = setup()
  const before = savings()
  workout(w, b)
  expect(x.turnaround).toMatchObject({ kind: '追加出資', amount: 13 })
  expect(x).toMatchObject({
    state: '減産',
    workers: 0,
    arrears: 0,
    reserves: 3,
    delinquent: 0,
  })
  expect(savings() - before).toBeCloseTo(12)
  expect(owner.reserves + x.reserves).toBe(90)
  Object.assign(x, { arrears: 12, delinquent: 12, losses: 12 })
  w.day += 90
  workout(w, b)
  expect(owner.reserves).toBe(87)
  expect(x.arrears).toBe(9)
  w.day += 270
  workout(w, b)
  expect(x.arrears).toBe(0)
})
it('transfers an insolvent business to a new sponsor and protects committed cash', () => {
  const { w, b, x, name, owner } = setup()
  Object.assign(owner, { customerFunds: 30, merchantDue: 30, advanced: 20 })
  expect(investor(b, 13, name)).toBeUndefined()
  x.investor = '旧出資者'
  owner.advanced = 0
  workout(w, b)
  expect(x.investor).toBe('出資者')
  expect(x.turnaround?.kind).toBe('事業買収')
})
it('liquidates even a farm when returns cannot cover the gap, and requires a viable funded entrant', () => {
  const { w, b, x, p, owner, savings } = setup()
  const before = savings()
  p.price[3] = 1.11
  p.used[3] = 0.001
  p.target[3] = 0
  if (p.forecast) p.forecast[3] = 0
  if (p.useTrend) p.useTrend[3] = 0
  workout(w, b)
  expect(x.turnaround?.kind).toBe('破産清算')
  expect(x.writtenOffWages).toBe(10)
  expect(savings() - before).toBeCloseTo(2)
  p.price[3] = 10
  p.used[3] = 5
  workout(w, b)
  expect(x.state).toBe('閉鎖')
  w.day += 90
  owner.profit = 0
  workout(w, b)
  expect(x.state).toBe('閉鎖')
  owner.profit = 5
  workout(w, b)
  expect(x.turnaround?.kind).toBe('新規参入')
  expect(x.workers).toBe(0)
  expect(x.writtenOffWages).toBe(10)
  expect(owner.reserves + x.reserves).toBe(100)
})
it('keeps closed service providers out of monthly settlement', () => {
  const { w, b, x } = setup('医療')
  b.serviceMarket = undefined
  workout(w, b)
  expect(x.state).toBe('閉鎖')
  reviewServices(b)
  expect(x.state).toBe('閉鎖')
})
it('requires a profitable trading desk to fund re-entry and spends its buffer only once', () => {
  const { w, b, x, owner } = setup('商社')
  x.wage = 1
  workout(w, b)
  merchantFlow(b).exports = 15
  planOffice(b, w.day)
  expect(x.state).toBe('閉鎖')
  expect(procurementShare(b)).toBe(0)
  payOffice(b, 10)
  w.day += 90
  workout(w, b)
  expect(x.turnaround?.kind).toBe('新規参入')
  b.merchants = 0
  x.payroll = 4
  payOffice(b, 0)
  expect(x.arrears).toBe(1)
  expect(x.reserves).toBe(0)
  expect(b.merchants).toBe(0)
  expect(owner.reserves).toBe(97)
})

it('uses measured local output up to demand after suspension and a save round trip', () => {
  const { w, b, x, p, name } = setup()
  b.industry = 0.01
  p.available![3] = 0
  p.used[3] = 5
  p.target[3] = 0
  if (p.forecast) p.forecast[3] = 0
  if (p.useTrend) p.useTrend[3] = 0
  if (p.spoiled) p.spoiled[3] = 0
  if (p.unpaid) p.unpaid[3] = 0
  x.state = '稼働'
  p.made[3] = 100
  sellOutput(b, name, [3])
  p.made[3] = 0
  x.state = '休止'
  sellOutput(b, name, [3])
  const saved = layOutBusiness(JSON.parse(JSON.stringify(x)))
  b.businesses![name] = saved
  expect(saved.recentOutput).toBe(100)
  workout(w, b)
  expect(saved.turnaround?.expected).toBeCloseTo(45)
  expect(saved.turnaround?.kind).toBe('追加出資')
})

it('allows one review for actual arrears repayment but never rolls it forward', () => {
  const { w, b, x, owner } = setup()
  owner.profit = 0
  x.payroll = 10
  x.disbursed = 14
  workout(w, b)
  expect(x.liquidationDeferred).toBe(w.day)
  expect(x.arrears).toBe(10)
  expect(x.state).toBe('休止')
  expect(owner.reserves).toBe(100)
  expect(
    layOutBusiness(JSON.parse(JSON.stringify(x))).liquidationDeferred,
  ).toBe(w.day)
  w.day += 90
  workout(w, b)
  expect(x.state).toBe('閉鎖')
})

it('honors the grace period at an already scheduled factory hearing', () => {
  const name = '製鋼所'
  const { w, b, x } = setup(name)
  b.factories = [name]
  Object.assign(x, { liquidationDeferred: w.day, losses: 25, reserves: 0 })
  for (const offset of [1, 90]) {
    w.day = x.liquidationDeferred! + offset
    w.hearings = { [w.day]: [{ baseId: b.id, name }] }
    reviewClosures(w)
    expect(x.state).toBe(offset === 1 ? '休止' : '閉鎖')
  }
})

it('limits hiring and raises together without spending committed money or reducing existing pay', () => {
  const { x } = setup()
  Object.assign(x, {
    openings: 20,
    wage: 13,
    turnoverTrend: 120,
    reserves: 42,
    customerFunds: 15,
    advanced: 15,
  })
  limitPayrollGrowth(x, 10, 10)
  expect(x.wage).toBe(12)
  expect(x.openings).toBe(10)
  x.turnoverTrend = 50
  x.openings = 20
  limitPayrollGrowth(x, 10, 10)
  expect(x.wage).toBe(10)
  expect(x.openings).toBe(10)
  x.turnoverTrend = 200
  x.openings = 20
  limitPayrollGrowth(x, 10, 10)
  expect(x.openings).toBe(20)
  expect(x.reserves).toBe(42)
})

it('reports prolonged wage default even after a return to profit', () => {
  const { w, b, x, owner } = setup()
  Object.assign(x, { delinquent: 26, losses: 0, profit: 1 })
  owner.profit = 0
  workout(w, b)
  expect(x.reason).toBe('賃金未払いの長期化・再建資金の調達失敗')
  expect(w.chronicle.at(-1)?.text).toContain(x.reason)
})

it('keeps an incomplete rescue unspent and accepts friendly foreign funds when the gap closes', () => {
  const { w, b, x, owner } = setup()
  const host = w.factions[b.ownerId]
  const ally = w.factions.f1
  Object.assign(ally, { budget: { trend: 1000, finance: { cash: 650 } } })
  const fund = ally.budget!.finance!
  fund.cash = 0.15 * ally.budget!.trend + 500
  const before = fund.cash
  host.bilateral = { [ally.id]: 5 }
  const key = relationKey(host.id, ally.id)
  w.relations[key] = 50
  owner.reserves = 11
  x.losses = 0
  workout(w, b)
  expect(owner.reserves).toBe(11)
  expect(fund.cash).toBe(before)
  expect(x.outside).toBeUndefined()
  owner.reserves = 12
  w.relations[key] = -50
  workout(w, b)
  expect(owner.reserves).toBe(12)
  w.relations[key] = 50
  workout(w, b)
  expect(x.turnaround?.funding).toMatchObject({
    privateCapital: 3,
    foreign: 10,
  })
  expect(owner.reserves).toBe(9)
  expect(fund.cash).toBeCloseTo(before - 10)
  expect(x.outside?.[ally.id]).toBeCloseTo(10)
  expect(x.arrears).toBe(0)
  expect(x.reserves).toBeCloseTo(3)
})

it('requires a current profitable quote and pays the deficit on re-entry', () => {
  const { w, b, x, owner } = setup('商社')
  x.wage = 1
  workout(w, b)
  b.merchants = -4
  w.day += 90
  w.ground = {
    day: w.day - 30,
    flows: {
      [b.id]: {
        entryMargin: 10,
        ordered: [],
        unmet: [],
        alternate: [],
        exports: [],
        curtailed: [],
      },
    },
    transit: [],
  }
  workout(w, b)
  expect(x.state).toBe('閉鎖')
  w.ground.day = w.day
  workout(w, b)
  expect(x.turnaround?.kind).toBe('新規参入')
  expect(b.merchants).toBe(0)
  expect(x.reserves).toBe(3)
  expect(owner.reserves).toBe(93)
})

it.each(['city', 'colony'] as const)(
  'funds a damaged %s farm on local costs only when the trial can run',
  (kind) => {
    const { w, b, x, p, owner } = setup()
    b.kind = kind
    b.damage = 0.8
    b.stock.food = 0
    b.balance.food = -10
    p.stock.fill(0)
    p.unitCost![3] = 12
    p.productionCost![3] = 1
    b.stock.water = 10
    b.stock.energy = 0
    Object.assign(x, { state: '閉鎖', closedDay: w.day - 90, arrears: 0 })
    workout(w, b)
    expect(x.state).toBe('閉鎖')
    b.stock.energy = 10
    p.productionCost![3] = 12
    workout(w, b)
    expect(x.state).toBe('閉鎖')
    p.productionCost![3] = 1
    workout(w, b)
    expect(x.turnaround?.kind).toBe('新規参入')
    expect(owner.reserves + x.reserves).toBe(102)
    expect(x.workers).toBe(0)
    expect(b.stock.food).toBe(0)
  },
)

it('requires a current relief margin to finance a desk in a ruined city', () => {
  const { w, b, x } = setup('商社')
  x.wage = 1
  workout(w, b)
  b.damage = 1
  b.merchants = -4
  w.day += 90
  const flow = { entryMargin: 100, reliefMargin: 1, ordered: [], unmet: [],
    alternate: [], exports: [], curtailed: [] }
  w.ground = { day: w.day, flows: { [b.id]: flow }, transit: [] }
  workout(w, b)
  expect(x.state).toBe('閉鎖')
  flow.reliefMargin = 10
  workout(w, b)
  expect(x.turnaround?.kind).toBe('新規参入')
  expect(b.merchants).toBe(0)
})

it('budgets net expansion from surplus without drawing down protected funds', () => {
  const { x } = setup()
  Object.assign(x, {
    openings: 50,
    wage: 10,
    newHire: false,
    reserves: 130,
    customerFunds: 30,
    merchantDue: 20,
    advanced: 10,
    arrears: 10,
  })
  // 60 free, of which 20 can support this month. Losses absorb half.
  limitPayrollGrowth(x, 10, 10, false, 1000, -10)
  expect(x.openings).toBe(11)
  x.openings = 50
  limitPayrollGrowth(x, 10, 10, false, 1000, -30)
  expect(x.openings).toBe(10)
  expect(x.reserves).toBe(130)
  expect(x.arrears).toBe(10)
  expect(x.wage).toBe(10)
  x.openings = 50
  x.newHire = true
  limitPayrollGrowth(x, 10, 10, false, 1000, -30)
  expect(x.openings).toBe(50)
})
