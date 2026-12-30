import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { createWorld } from './index'
import { companyValues } from './companyValues'
import { fundOperators, openBank } from './credit'
import { supplementWages } from './companySharing'
import { recruit, renewShifts } from './labor'
import { cooperative } from './plotRecords'
import { splitLot } from './plots'
import { researchLandscape } from './serviceMethods'
import { syncEmployers, watchEmployerHires } from './servicePlots'
import { payWorkplaces } from './servicePayWasm'
import { settleServices } from './serviceReview'
import { networkServices, reviewServices, services } from './services'
import type { Base } from './types'

const name = '情報通信'
function setup() {
  const w = createWorld(2026)
  const b = w.bases.b0
  b.serviceDemand = b.population * 0.02
  recruit(b, 1)
  const p = ((b.plots ??= {})[name] = cooperative(-1))
  splitLot(p, '', 'firm', 3)
  const x = b.businesses![name]
  Object.assign(x, { workers: 100, payroll: 100, reserves: 1000, arrears: 0 })
  syncEmployers(p, x)
  const f = ((w.companies ??= {}).firm = {
    id: 'firm',
    home: b.id,
    specialty: name,
    country: b.ownerId,
    branches: [],
    history: [],
    cash: 0,
    capital: 0,
    invested: 0,
    received: 0,
    fees: 0,
    purchases: 0,
    values: companyValues(w.seed, 'firm'),
  })
  f.values.sharing = 100
  p.lots[1].premium = 2.4
  p.lots[1].result = 100
  return { w, b, x, p }
}
function books(b: Base) {
  return { labor: b.labor, shop: b.businesses![name], p: b.plots![name] }
}

it('settles preferences, transferred positions, restricted funds and payroll tax across areas once', ({
  onTestFinished,
}) => {
  const { w, b, x, p } = setup()
  x.workers = 1000
  const transfer = structuredClone(b)
  splitLot(transfer.plots![name], '', 'other', 2)
  transfer.plots![name].lots[0].employer!.advanced = 400
  const locked = structuredClone(b)
  locked.businesses![name].customerFunds = 990
  const stopped = structuredClone(b)
  stopped.plots![name].lots[1].stopped = true
  const closed = structuredClone(b)
  closed.businesses![name].state = '閉鎖'
  const sites = [b, transfer, locked, stopped, closed]
  const expected = structuredClone(sites)
  const reference: number[][] = [],
    actual: number[][] = []
  watchEmployerHires(w, (_, added) => reference.push(added))
  for (const site of expected) supplementWages(w, site)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  watchEmployerHires(w, (_, added) => actual.push(added))
  payWorkplaces(e.world!, w, [
    [b, transfer],
    [locked, stopped, closed],
  ])
  expect(e.world!.counts[201]).toBe(1)
  expect(actual).toEqual(reference)
  expect(actual[0][1]).toBeGreaterThan(270)
  expect(p.lots[1].premium).toBeGreaterThan(0)
  expect(locked.plots![name].lots[1].premium).toBeUndefined()
  expect(sites.map(books)).toEqual(expected.map(books))
  syncEmployers(p, x)
  expect(books(b)).toEqual(books(expected[0]))
})

it('includes shared strikes in both job auctions and shift renewals', ({
  onTestFinished,
}) => {
  const { w, b, p, x } = setup()
  const firm = p.lots[1].employer!
  x.arrears = firm.arrears = 30
  firm.delinquent = 3
  const expected = structuredClone(b)
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const run of [recruit, renewShifts]) {
    setEngine(undefined)
    run(expected, 1, w.companies)
    setEngine(e)
    run(b, 1, w.companies)
    expect(books(b)).toEqual(books(expected))
  }
  expect(e.world!.counts[202]).toBe(2)
})

it('posts shared service capacity and operator recovery inside network allocation and settlement', ({
  onTestFinished,
}) => {
  const { b, p } = setup()
  p.lots[1].employer!.strike = 0.3
  const fields = researchLandscape(2026, services)
  // The second site must use the staff column in its own network row,
  // not the host workspace at the end of the shared allocation ledger.
  const other = structuredClone(b)
  other.id = 'extra'
  other.businesses![name].workers = 140
  other.plots![name].lots[1].stopped = true
  const sites = [b, other]
  const expected = structuredClone(sites)
  networkServices(expected)
  for (const site of expected) {
    site.businesses![name].reserves += 70
    reviewServices(site, true, fields)
  }
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  networkServices(sites)
  for (const site of sites) site.businesses![name].reserves += 70
  settleServices(e.world!, sites, fields)
  expect(e.world!.counts[203]).toBe(1)
  expect(e.world!.counts[204]).toBe(1)
  expect(sites.map((s) => s.serviceMarket)).toEqual(
    expected.map((s) => s.serviceMarket),
  )
  expect(sites.map(books)).toEqual(expected.map(books))
})

it('shares bank exposure across operator loans and does not duplicate an advance', ({
  onTestFinished,
}) => {
  const { w, b, x, p } = setup()
  const f = w.factions[b.ownerId]
  f.bank = { ...openBank(), cash: 1000, equity: 40 }
  const company = w.companies!.firm
  company.branches = []
  p.item = 15
  b.unmanned = false
  b.blockade = undefined
  b.plots = {}
  b.businesses = {}
  x.reserves = 100
  x.payroll = 10
  p.lots[0].employer!.reserves = 99
  const l = p.lots[1]
  l.employer!.reserves = 1
  l.premium = undefined
  l.sales = 20
  l.result = 5
  for (const activity of ['製鋼所', '機械工場']) {
    b.plots[activity] = structuredClone(p)
    b.businesses[activity] = structuredClone(x)
    company.branches.push({ base: b.id, name: activity, cost: 10, losses: 0 })
  }
  const expected = structuredClone(w)
  fundOperators(expected)
  fundOperators(expected)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  fundOperators(w)
  fundOperators(w)
  expect(e.world!.counts[207]).toBe(2)
  expect(f.bank.book.map((l) => l.principal)).toEqual([8, 2])
  expect(f.bank).toEqual(expected.factions[b.ownerId].bank)
  expect(b.plots).toEqual(expected.bases[b.id].plots)
  expect(b.businesses).toEqual(expected.bases[b.id].businesses)
})
