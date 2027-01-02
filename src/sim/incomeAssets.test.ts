import { it, expect } from 'vitest'
import { settleHousing } from './housing'
import { createWorld, step } from './index'
import {
  closeIncomeAccounts,
  incomeSummary,
  type IncomeBand,
} from './incomeAssets'
import { boardSavings, landSavings, moveFundUnits } from './baggage'
import type { Ship } from './types'
import { START_DAY, empty } from './core'
import { creditMonth, openBank } from './credit'

const sum = (rows: IncomeBand[], key: keyof IncomeBand) =>
  rows.reduce((s, x) => s + x[key], 0)

it('reclassifies real income quarterly without changing personal assets or mortgage debt', () => {
  const w = createWorld(0),
    b = w.bases.b0
  const h = b.households!
  const fund = h.groups[0]
  for (const g of h.groups) {
    g.wages = g.support = g.dividends = g.benefits = g.capitalIncome = 0
    g.bonds = 0
    delete g.incomeRecord
  }
  expect(incomeSummary([b])).toBeUndefined()
  fund.fundUnits = { f0: 27 }
  fund.bonds = 13
  const bank = (w.factions.f0.bank = openBank())
  bank.book.push(
    {
      base: b.id,
      home: true,
      balance: 30,
      rate: 0,
      age: 0,
      missed: 0,
      name: '住宅',
      principal: 30,
      stake: 0,
    },
    {
      base: b.id,
      foreign: 'f0',
      site: b.id,
      group: 0,
      stake: 18,
      balance: 5,
      principal: 5,
      rate: 0.025,
      age: 1,
      missed: 0,
      name: '農場',
    },
  )
  b.capital = {
    stock: 60,
    pending: 0,
    lastInvestment: 0,
    damage: 0,
    depreciation: 0,
    housing: 60,
  }
  w.day = START_DAY + 30
  closeIncomeAccounts(w)
  const first = incomeSummary([b])!
  const savings = h.groups.reduce((n, g) => n + g.savings, 0)
  expect(sum(first, 'population')).toBeCloseTo(b.population, 3)
  for (const g of h.groups) g.wages = g.population * 20
  w.day += 30
  closeIncomeAccounts(w)
  expect(incomeSummary([b])![0].population).toBe(first[0].population)
  w.day += 30
  closeIncomeAccounts(w)
  const last = incomeSummary([b])!
  expect(last[4].population).toBeGreaterThan(first[4].population)
  for (const rows of [first, last]) {
    expect(sum(rows, 'savings')).toBeCloseTo(savings, 4)
    expect(sum(rows, 'shares')).toBeCloseTo(27)
    expect(sum(rows, 'stakes')).toBeCloseTo(18)
    expect(sum(rows, 'bonds')).toBeCloseTo(13)
    expect(sum(rows, 'debt')).toBeCloseTo(30)
    expect(sum(rows, 'property')).toBeCloseTo(60)
  }
})

it('carries fund subscriptions with migrants once across a saved voyage', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    to = w.bases.b1
  const group = b.households!.groups[0]
  group.savings = 60
  group.fundUnits = { f0: 20 }
  const ship = { passengers: b.population / 4 } as Ship
  boardSavings(b, ship)
  expect(group.fundUnits.f0).toBe(15)
  expect(group.savings).toBe(45)
  const saved = JSON.parse(JSON.stringify(ship))
  delete to.households
  landSavings(to, saved)
  landSavings(to, saved)
  const recipient = w.bases.b1.households!
  expect(recipient.groups[0].savings).toBe(15)
  expect(recipient.groups[0].fundUnits!.f0).toBe(5)
  moveFundUnits(recipient.groups[0], group, 0.4)
  expect(group.fundUnits.f0).toBe(17)
  expect(recipient.groups[0].fundUnits!.f0).toBe(3)
})

it('balances bond claims and quarterly holdings, including after a reload', () => {
  const world = createWorld(2026)
  for (let d = 0; d < 60; d++) step(world)
  const copy = JSON.parse(JSON.stringify(world))
  for (let d = 0; d < 30; d++) {
    step(world)
    step(copy)
  }
  const bases = Object.values(world.bases)
  const rows = incomeSummary(bases)!
  expect(rows).toEqual(incomeSummary(Object.values(copy.bases)))
  const total = Object.values(world.factions).reduce(
    (s, f) => s + (f.budget?.finance?.principal[0] ?? 0),
    0,
  )
  expect(sum(rows, 'bonds')).toBeCloseTo(total, 3)
  expect(sum(rows, 'disposable')).toBeCloseTo(
    bases.reduce(
      (s, b) =>
        s +
        (b.households?.groups.reduce(
          (v, g) =>
            v +
            g.wages +
            g.dividends +
            g.benefits +
            g.support +
            (g.capitalIncome ?? 0),
          0,
        ) ?? 0) +
        (b.occupations?.inKind ?? 0),
      0,
    ),
    3,
  )
})

it.each([false, true])('pays holders abroad and in transit without treating principal as income (merger %s)', merged => {
  const w = createWorld(0)
  w.day = START_DAY + 90
  const f = w.factions.f0
  f.bank = { ...openBank(), cash: 100, equity: 40, deposits: 60 }
  const foreign = w.bases.b1.households!.groups[0]
  foreign.fundUnits = { f0: 60 }
  const ship: Ship = {
    id: 'test',
    name: '移民船',
    ownerId: f.id,
    bodyId: 'earth',
    cargo: empty(),
    dvLeft: 0,
    strength: 0,
    kind: 'cargo',
    passengers: 2,
    fundUnits: [{ f0: 40 }],
    savings: [0],
  }
  w.ships.test = ship
  if (merged) {
    w.factions.f2.mergedInto = 'f0'
    w.factions.f3.mergedInto = 'f2'
    w.factions.f2.bank = openBank()
    w.factions.f3.bank = openBank()
    foreign.fundUnits = { f2: 20, f0: 11, f3: 29 }
    ship.fundUnits = [{ f2: 7, f3: 33 }]
  }
  creditMonth(w)
  // The fund returns 25% of spare cash and distributes equity over 25% of deposits.
  const principal = (100 - 0.25 * 60) * 0.25,
    dividends = 40 - 0.25 * 60
  expect(ship.savings![0]).toBeCloseTo((principal + dividends) * 0.4)
  expect(foreign.capitalIncome).toBeCloseTo(dividends * 0.6)
  const remaining = 100 - principal - dividends
  expect(ship.fundUnits![0]!.f0).toBeCloseTo(remaining * 0.4)
  expect(foreign.fundUnits.f0).toBeCloseTo(remaining * 0.6)
  expect(foreign.fundUnits.f2).toBeUndefined()
  expect(foreign.fundUnits.f3).toBeUndefined()
  expect(Object.keys(ship.fundUnits![0]!)).toEqual(['f0'])
})

it('includes collected rent once in owner income without creating deposits', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const groups = b.households!.groups
  w.day += 30
  const deposits = () => groups.reduce((n, g) => n + g.savings, 0)
  const cash = deposits()
  groups[0].capitalIncome = 7
  closeIncomeAccounts(w)
  const initial = groups.map((g) => g.incomeRecord!.disposable)
  settleHousing(b, w.factions[b.ownerId], false)
  const rent = b.housing!.cash
  expect(rent).toBeGreaterThan(0)
  expect(b.housing!.imputed).toBeGreaterThan(0)
  expect(deposits()).toBeCloseTo(cash, 4)
  closeIncomeAccounts(w)
  for (const [i, g] of groups.entries()) {
    // The rent distribution is proportional to deposits after paying rent.
    expect(g.incomeRecord!.disposable - initial[i]).toBeCloseTo(
      (rent * g.savings) / cash,
      5,
    )
  }
  b.housing!.ownership = 1
  settleHousing(b, w.factions[b.ownerId], false)
  closeIncomeAccounts(w)
  expect(sum(incomeSummary([b])!, 'disposable')).toBeCloseTo(
    initial.reduce((a, x) => a + x, 0) + rent,
    4,
  )
})
