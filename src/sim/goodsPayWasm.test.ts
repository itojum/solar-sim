import { expect, it } from 'vitest'
import { setEngine } from '../wasm/engine'
import { testEngine } from '../test/wasm'
import { coldWorld } from './index'
import { settleBusiness } from './business'
import { finishGoods, settleBasics } from './basicFacilities'
import { settleGoods } from './goodsPayroll'
import { openDistrict } from './regionalProduction'
import { prepareRegionalFirms } from './regionalFirms'
import { cooperative, refreshCapacity, splitLot } from './plots'
import { syncEmployers } from './servicePlots'
import type { Base, Business } from './types'

const name = '製鋼所'
function opening() {
  const w = coldWorld(0),
    b = w.bases.b0
  const x: Business = {
    rate: 1,
    reason: '',
    losses: 0,
    state: '稼働',
    profit: 0,
    cost: 100,
    revenue: 100,
    workers: 100,
    payroll: 100,
    reserves: 0,
    capacity: 1000,
  }
  b.businesses = { [name]: x }
  b.labor = {
    force: 100,
    employed: 100,
    unemployed: 0,
    unemployment: 0,
    reference: 1,
    automation: 1,
    payroll: 100,
    incomeTax: 20,
  }
  const p = cooperative(15)
  b.plots = { [name]: p }
  splitLot(p, '', 'A', 3)
  syncEmployers(p, x)
  p.lots[1].stopped = true
  refreshCapacity(p)
  return { w, b, p, x }
}

function books(b: Base) {
  return {
    labor: b.labor,
    plots: b.plots,
    companies: b.businesses,
    dividends: b.dividends,
  }
}

it('matches individual payroll, inventory accounts and the cooperative residual', ({
  onTestFinished,
}) => {
  const { b, p, x } = opening()
  p.lots[1].stopped = false
  p.lots[1].method = '省電力'
  p.lots[1].employer!.strike = 0.2
  p.lots[1].premium = 3
  p.accounts = {
    A: {
      stock: 5,
      value: 8,
      afloat: 0,
      transit: 0,
      arrived: 0,
      accepted: 0,
      cost: 12,
      sales: 25,
      margin: 13,
      stockChange: 4,
    },
  }
  x.soldCost = 34
  x.stockChange = 12
  x.payroll = 103
  x.reserves = 25
  x.subsidy = 10
  refreshCapacity(p)
  const expected = structuredClone(b)
  settleGoods(expected, name, expected.businesses![name], 7, 1)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  settleGoods(b, name, x, 7, 1)
  expect(books(b)).toEqual(books(expected))
  expect(e.world!.counts[208]).toBe(1)
  expect(e.world!.counts[201]).toBe(0)
})

it('clears joint and individual workplace claims in one ledger', ({
  onTestFinished,
}) => {
  const { w, b, x } = opening()
  const other = w.bases.b19
  const sites = [b, other]
  for (const site of sites) {
    site.industry = 1
    site.factories = [name]
    site.facilities = []
  }
  other.businesses = { [name]: { ...x, reserves: 50 } }
  other.labor = { ...b.labor! }
  function run(sites: Base[]) {
    const { market } = openDistrict(sites)
    prepareRegionalFirms(market, sites)
    settleGoods(market, name, market.businesses![name])
    return [market, ...sites].map(books)
  }
  const expected = run(structuredClone(sites))
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(sites)).toEqual(expected)
  expect(e.world!.counts[208]).toBe(1)
  expect(b.labor!.payroll).toBe(70)
  expect(other.labor.payroll).toBe(100)
})

it('batches factory and utility pay, preserving a hearing and intervening payments', ({
  onTestFinished,
}) => {
  const { w, b, x } = opening()
  const utility = b.facilities[3]!
  utility.level = 1
  b.businesses![utility.type] = { ...x, reserves: 10, profit: -15, losses: 2 }
  x.state = '休止'
  x.losses = 23
  x.rate = 0
  function run(world: typeof w, live: boolean) {
    const b = world.bases.b0
    const pending: Array<() => void> = []
    const bill = {
      collected: 0,
      revenue: 100,
      soldCost: 0,
      inventory: 0,
      transit: 0,
      receipts: undefined,
      stockChange: 0,
      cost: 250,
    }
    settleBusiness(world, b, name, -150, 2, false, false, bill, pending)
    pending.push(() => {
      b.businesses![utility.type].reserves += 10
    })
    if (live) finishGoods(pending, [b], [b])
    else {
      for (const end of pending) end()
      settleBasics(b, world.factions[b.ownerId], false)
    }
    return { financial: books(b), hearings: world.hearings }
  }
  const expected = run(structuredClone(w), false)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(run(w, true)).toEqual(expected)
  expect(w.hearings).toBeDefined()
  expect(e.world!.counts[208]).toBe(2)
})
