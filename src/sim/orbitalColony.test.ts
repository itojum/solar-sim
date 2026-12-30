import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { fundSettlers } from './siteFixture'
import { planColonies } from './orbitalColony'
import { advanceOrbitalDepots } from './orbitalDepot'
import { dispatchGrid } from './grid'
import { resources } from './core'
import { layOutWorld } from './shapes'
import type { World } from './types'

function ready() {
  const w = coldWorld(2026),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  fundSettlers(f, p)
  Object.assign(f.tech, { life: 4, energy: 3, shipbuilding: 4 })
  for (const r of resources) p.stock[r] = Math.max(1e7, p.reserves[r])
  p.businesses = {
    太陽光パネル群: {
      state: '稼働',
      reserves: 1e7,
      profit: 1e4,
      losses: 0,
      reason: '',
      rate: 1,
    },
  }
  p.plant!.salePrice = undefined
  p.plant!.price[4] = 2
  p.grid!.fuel = 100
  return w
}
function month(w: World) {
  for (let i = 0; i < 30; i++) {
    w.day++
    advanceOrbitalDepots(w)
    dispatchGrid(w.bases.b0, w.day)
  }
  planColonies(w)
}
it('requires heat demand, local technology and a funded customer', () => {
  const w = ready(),
    p = w.bases.b0
  p.grid!.fuel = 0
  planColonies(w)
  expect(w.orbitalDepots).toBeUndefined()
  p.grid!.fuel = 100
  p.businesses!.太陽光パネル群.reserves = 0
  planColonies(w)
  expect(w.orbitalDepots).toBeUndefined()
  p.businesses!.太陽光パネル群.reserves = 1e6
  w.factions[p.ownerId].tech.life = 3
  planColonies(w)
  expect(w.orbitalDepots).toBeUndefined()
})
it('builds, pays from measured savings, expands, then returns people when the buyer closes', () => {
  const w = ready(),
    p = w.bases.b0,
    pop = p.population
  planColonies(w)
  const d = w.orbitalDepots!.b0
  expect(d.colony!.sales).toBe(0)
  month(w)
  month(w)
  expect(d.habitat!.people).toBe(10)
  const copy = structuredClone(w)
  layOutWorld(copy)
  for (const world of [w, copy]) for (let i = 0; i < 52; i++) month(world)
  expect(d.colony!.sales).toBeGreaterThan(0)
  expect(d.colony!.peak).toBe(50)
  expect(copy.orbitalDepots).toEqual(w.orbitalDepots)
  expect(copy.bases.b0.orbitalLink).toEqual(p.orbitalLink)
  p.businesses!.太陽光パネル群.state = '閉鎖'
  for (let i = 0; i < 10; i++) month(w)
  expect(d.retired).toBe(true)
  expect(p.orbitalLink!.crew).toBe(0)
  expect(d.colony!.contractions).toBeGreaterThan(0)
  expect(p.population).toBe(pop)
})

it('caps metered payments even when peaking fuel prices spike', () => {
  const w = ready(),
    p = w.bases.b0
  planColonies(w)
  month(w)
  month(w)
  const a = w.orbitalDepots!.b0.colony!
  const link = p.orbitalLink!
  const buyer = p.businesses!.太陽光パネル群
  p.plant!.price[4] = 1e6
  link.gridFuel += 1e6
  const cash = buyer.reserves
  planColonies(w)
  const paid = cash - buyer.reserves
  expect(paid).toBeGreaterThan(0)
  expect(paid).toBeLessThan(cash * 0.01)
  expect(a.sales).toBeCloseTo(paid)
  planColonies(w)
  expect(buyer.reserves).toBe(cash - paid)
  w.day = a.since + 1801
  link.gridFuel += 1e6
  planColonies(w)
  expect(a.sales - paid).toBeCloseTo(paid - a.construction! / 60)
})

it('protects ground food and includes launch fuel before committing a resupply', () => {
  const w = ready(),
    p = w.bases.b0
  p.stock.food = p.reserves.food * 0.35
  planColonies(w)
  expect(w.orbitalDepots).toBeUndefined()
  p.stock.food = p.reserves.food
  planColonies(w)
  const d = w.orbitalDepots!.b0
  p.stock.fuel = p.reserves.fuel * 0.2 + 1e-7
  const before = d.colony!.outlay
  for (let i = 0; i < 30; i++) {
    w.day++
    advanceOrbitalDepots(w)
  }
  planColonies(w)
  expect(d.flight).toBeUndefined()
  expect(d.colony!.outlay).toBe(before)
  p.stock.fuel = 1e7
  month(w)
  expect(d.flight).toBeDefined()
})

function investor(w: World, id: string) {
  const p = w.bases.b0
  return {
    id,
    home: p.id,
    country: p.ownerId,
    specialty: '製鋼所',
    capital: 10000,
    cash: 1e6,
    invested: 0,
    received: 0,
    fees: 0,
    purchases: 0,
    branches: [{ base: p.id, name: '製鋼所', cost: 1, losses: 0 }],
    history: [],
  } as NonNullable<World['companies']>[string]
}

it('finances construction and payroll from private capital without a treasury subsidy', () => {
  const w = ready(),
    p = w.bases.b0,
    budget = w.factions[p.ownerId].budget!
  budget.reserves = 0
  w.companies = { co0: investor(w, 'co0') }
  w.orbitCompanies = false
  planColonies(w)
  expect(w.orbitalDepots).toBeUndefined()
  delete w.orbitCompanies
  planColonies(w)
  const d = w.orbitalDepots!.b0,
    firm = w.companies.co0
  expect(d.rights!.shares).toEqual({ 'company/co0': 100 })
  expect(firm.invested).toBeCloseTo(d.colony!.construction! + d.project!.target)
  for (let i = 0; i < 60; i++) month(w)
  expect(d.colony!.peak).toBeGreaterThan(0)
  expect(d.habitat!.savings).toBeGreaterThan(0)
  expect(budget.reserves).toBe(0)
  expect(firm.received).toBeGreaterThan(0)
  expect(firm.invested + d.colony!.sales - d.colony!.outlay).toBeCloseTo(
    d.project!.reserves + firm.received,
  )
})

it('matches Wasm thermal bids, metered service and withdrawal over monthly closings', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = ready()
  const reference = structuredClone(w)
  function operate(world: World) {
    planColonies(world)
    for (let i = 0; i < 12; i++) month(world)
    world.bases.b0.businesses!.太陽光パネル群.state = '閉鎖'
    for (let i = 0; i < 10; i++) month(world)
  }
  operate(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  operate(w)
  expect(wasm.world!.counts[89]).toBeGreaterThan(0)
  expect(wasm.world!.counts[90]).toBeGreaterThan(0)
  expect(w.orbitalDepots).toEqual(reference.orbitalDepots)
  expect(w.bases.b0.orbitalLink).toEqual(reference.bases.b0.orbitalLink)
  expect(w.bases.b0.stock).toEqual(reference.bases.b0.stock)
  expect(w.bases.b0.businesses).toEqual(reference.bases.b0.businesses)
})

it('matches Wasm private and mixed subscriptions including tied firms and public fallback', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const probe = ready()
  probe.companies = { co0: investor(probe, 'co0') }
  planColonies(probe)
  const total = probe.companies.co0.invested
  expect(total).toBeGreaterThan(0)
  const wasm = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const mode of ['mixed', 'private', 'disabled', 'short', 'closed']) {
    const w = ready(),
      p = w.bases.b0
    w.factions[p.ownerId].budget!.reserves = mode === 'short' ? 0 : total * 3
    const firms = (w.companies = {
      bad: investor(w, 'bad'),
      co10: investor(w, 'co10'),
      co2: investor(w, 'co2'),
      co1: investor(w, 'co1'),
    })
    firms.bad.branches[0].losses = 1
    for (const f of [firms.co10, firms.co2, firms.co1]) {
      f.cash = f.capital * 0.25 + total * (mode === 'private' ? 5 : 1.01)
      if (mode === 'closed') f.closed = 1
    }
    if (mode === 'disabled') w.orbitCompanies = false
    const reference = structuredClone(w)
    planColonies(reference)
    setEngine(wasm)
    planColonies(w)
    setEngine(undefined)
    expect(w.orbitalDepots).toEqual(reference.orbitalDepots)
    expect(w.factions[p.ownerId].budget).toEqual(
      reference.factions[p.ownerId].budget,
    )
    expect(w.factions[p.ownerId].settlementBill).toEqual(
      reference.factions[p.ownerId].settlementBill,
    )
    expect(w.companies).toEqual(reference.companies)
    expect(p.stock).toEqual(reference.bases.b0.stock)
    if (mode === 'mixed')
      expect(w.orbitalDepots!.b0.rights!.shares).toEqual({
        'company/co10': 25,
        'company/co2': 25,
        ['state/' + p.ownerId]: 50,
      })
    if (mode === 'short') expect(w.orbitalDepots).toBeUndefined()
  }
  expect(wasm.world!.counts[205]).toBe(5)
  expect(wasm.world!.counts[206]).toBe(5)
})
