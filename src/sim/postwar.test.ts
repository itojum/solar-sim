import { auditBudgets, parties } from './nationalAccounts'
import { expect, it } from 'vitest'
import {
  agreePeace,
  reconstruct,
  reconstructionOrder,
  settlePeace,
} from './postwar'
import { createWorld, step, type War } from './index'
import { supplySite } from './siteFixture'
import { material } from './materialId'
import { YEAR } from './core'
import { layOutWorld } from './shapes'
import { releaseWarrants } from './procurement'
import { repairUnits } from './facilities'
import type { Budget } from './budget'

function scenario() {
  const w = createWorld(2026),
    b = w.bases.b0
  const a = w.factions[b.ownerId],
    d = w.factions.f1
  const war: War = {
    attacker: a.id,
    defender: d.id,
    targetId: b.id,
    prewarDamage: 0.02,
    started: w.day - 90,
    shipId: 's90',
    siege: 0,
    supply: 0,
    cause: 'test',
  }
  b.damage = 0.08
  releaseWarrants(w)
  a.budget = {
    revenue: 1200,
    spending: 120,
    reserves: 500,
    balance: 1080,
  } as Budget
  d.budget = {
    revenue: 100,
    spending: 120,
    reserves: 0,
    balance: -20,
  } as Budget
  agreePeace(w, war, false)
  return { w, b, a, d, war, c: w.postwar![0] }
}
it('transfers once per closing, excludes escrow and preserves both GDP and total cash', () => {
  const { w, b, a, d, c } = scenario(),
    from = a.budget!,
    to = d.budget!,
    gdp = a.accounts?.gdp
  settlePeace(w)
  expect(c.paid).toBe(0)
  w.day += 30
  b.plant!.warrant = { owner: a.id, arms: 280, works: 200 }
  settlePeace(w)
  settlePeace(w)
  expect(c.paid).toBe(0.5)
  expect(from.reserves + to.reserves).toBe(500)
  expect(from.reparationsPaid).toBeCloseTo((0.5 * YEAR) / 30)
  expect(from.reparationsPaid).toBe(to.reparationsReceived)
  expect(from.revenue - from.spending).toBeCloseTo(from.balance)
  expect(to.revenue - to.spending).toBeCloseTo(to.balance)
  expect(a.accounts?.gdp).toBe(gdp)
  w.day += 30
  from.reserves = 490
  settlePeace(w)
  expect(c.paid).toBe(0.5)
})
it('retains the prewar floor across a mid-war save, handles occupations and legacy wars', () => {
  const { w, b, war } = scenario()
  delete w.postwar
  w.wars = [war]
  const v = JSON.parse(JSON.stringify(w))
  layOutWorld(v)
  agreePeace(v, v.wars[0], true)
  expect(v.postwar![0]).toMatchObject({
    payer: war.defender,
    recipient: war.attacker,
    host: b.ownerId,
    floor: 0.02,
  })
  delete war.prewarDamage
  agreePeace(w, war, false)
  expect(w.postwar![0].remainingDamage).toBe(0)
})
it('reserves ordinary maintenance and books only paid repairs above the pre-war floor', () => {
  const { w, b, a, c } = scenario()
  supplySite(b)
  const p = b.plant!,
    monthly = repairUnits(b, a)
  p.buildGrant = 1e6
  p.warrant!.works = 1e6
  const orders = p.publicOrders ?? 0
  expect(reconstructionOrder(w, b)).toBe(0)
  w.day += 30
  expect(reconstructionOrder(w, b)).toBeCloseTo(monthly)
  p.stock[material] = monthly
  reconstruct(w, b)
  expect(c.spent).toBe(0)
  p.stock[material] = monthly * 1.5
  b.blockade = 'f1'
  reconstruct(w, b)
  b.blockade = undefined
  p.warrant!.owner = 'other'
  reconstruct(w, b)
  expect(c.spent).toBe(0)
  p.warrant!.owner = a.id
  reconstruct(w, b)
  expect(c.spent).toBeGreaterThan(0)
  expect(p.stock[material]).toBeGreaterThanOrEqual(monthly - 1e-8)
  expect(p.publicOrders! - orders).toBeCloseTo(c.spent)
  expect(b.damage).toBeLessThan(0.08)
  const last = c.spent
  reconstruct(w, b)
  expect(c.spent).toBe(last)
  expect(releaseWarrants(w)[a.id].works).toBeCloseTo(c.spent)
  w.day += 30
  supplySite(b)
  b.damage = 0.021
  reconstruct(w, b)
  expect(b.damage).toBeCloseTo(0.02)
})
it('suspends at war, shares one payment limit, and expires unpaid claims after 24 closings', () => {
  const { w, c, war } = scenario()
  agreePeace(w, war, false)
  w.day += 30
  w.wars.push(war)
  settlePeace(w)
  expect(c.paid).toBe(0)
  w.wars = []
  for (let i = 2; i <= 24; i++) {
    w.day += 30
    settlePeace(w)
  }
  expect(w.postwar).toBeUndefined()
  const totals = w.chronicle.flatMap((e) =>
    e.peaceTotals ? [e.peaceTotals.paid] : [],
  )
  expect(totals).toEqual([23, 0])
})
it('continues an active settlement after save and load through a real closing', () => {
  const w = createWorld(0)
  for (let i = 0; i < 60; i++) step(w)
  const b = w.bases.b0
  const floor = b.damage
  b.damage += 0.04
  agreePeace(
    w,
    {
      attacker: 'f0',
      defender: 'f1',
      targetId: b.id,
      prewarDamage: floor,
    } as War,
    false,
  )
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  for (let i = 0; i < 30; i++) {
    step(w)
    step(copy)
  }
  expect(w.postwar![0].remainingDamage).toBeLessThanOrEqual(0.041)
  expect(JSON.parse(JSON.stringify(w.postwar))).toEqual(
    JSON.parse(JSON.stringify(copy.postwar)),
  )
  expect(copy.factions.f0.budget.reserves).toBe(w.factions.f0.budget!.reserves)
})
it('records the same cross-border transfer in both ledgers without changing GDP by expenditure', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 90; i++) step(w)
  const a = w.factions.f0,
    d = w.factions.f1
  const payer = a.budget!
  payer.reserves += payer.spending + payer.revenue
  const before = [a, d].map((f) => f.accounts!.audit!.expenditure)
  agreePeace(
    w,
    {
      attacker: a.id,
      defender: d.id,
      targetId: 'b0',
    } as War,
    false,
  )
  w.day += 30
  settlePeace(w)
  auditBudgets(w)
  const cross = (from: '政府' | '海外', to: '政府' | '海外') =>
    parties.indexOf(from) * parties.length + parties.indexOf(to)
  expect(payer.reparationsPaid).toBeGreaterThan(0)
  expect(a.accounts!.audit!.payments[cross('政府', '海外')]).toBe(
    payer.reparationsPaid,
  )
  expect(d.accounts!.audit!.payments[cross('海外', '政府')]).toBe(
    payer.reparationsPaid,
  )
  expect([a, d].map((f) => f.accounts!.audit!.expenditure)).toEqual(before)
})

it('settles concurrent peace terms in agreement order with the Zig ledger', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, b, a, war } = scenario()
  agreePeace(w, war, false)
  b.plant!.warrant = { owner: a.id, arms: 280, works: 200 }
  const ref = structuredClone(w)
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (let month = 1; month <= 24; month++) {
    for (const x of [ref, w]) {
      setEngine(x === ref ? undefined : e)
      x.day += 30
      if (month === 3) x.wars.push(war)
      if (month === 4) x.wars = []
      settlePeace(x)
      settlePeace(x)
    }
    expect(w.postwar).toEqual(ref.postwar)
    expect(w.factions[a.id].budget).toEqual(ref.factions[a.id].budget)
    expect(w.factions.f1.budget).toEqual(ref.factions.f1.budget)
  }
  expect(w.chronicle).toEqual(ref.chronicle)
  expect(e.world!.counts[116]).toBe(47)
})
