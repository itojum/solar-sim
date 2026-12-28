import { expect, it } from 'vitest'
import { coldWorld } from './index'
import {
  cooperative,
  productionShare,
  refreshCapacity,
  splitLot,
} from './plots'
import { serviceDispute, syncEmployers, clearGoodsClaims } from './servicePlots'
import { settleGoods } from './goodsPayroll'
import { openDistrict } from './regionalProduction'
import { prepareRegionalFirms } from './regionalFirms'
import { taxByOwner } from './tax'
import type { Business } from './types'

function fixture(name: string, item: number) {
  const w = coldWorld(0)
  const b = w.bases.b0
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
  const p = cooperative(item)
  b.plots = { [name]: p }
  splitLot(p, '', 'A', 3)
  syncEmployers(p, x)
  p.lots[1].stopped = true
  refreshCapacity(p)
  return { w, b, p, x, coop: p.lots[0].employer!, firm: p.lots[1].employer! }
}

it.each([
  ['製鋼所', 15],
  ['農場', 3],
] as const)(
  'pays the retained staff of %s only from their own employer',
  (name, item) => {
    const { w, b, p, x, coop, firm } = fixture(name, item)
    settleGoods(b, name, x)
    expect(coop.disbursed).toBe(70)
    expect(firm.arrears).toBe(30)
    expect(x.disbursed).toBe(70)
    expect(b.labor!.payroll).toBe(70)
    expect(b.labor!.paidWorkers).toBe(70)
    expect(b.labor!.incomeTax).toBeCloseTo(14)
    expect(coop.profit + firm.profit).toBeCloseTo(x.profit)
    taxByOwner(w)
    expect(x.tax).toBeCloseTo(6)
    expect(x.reserves).toBeCloseTo(24)
    expect(firm.reserves).toBe(0)
    firm.delinquent = 3
    p.lots[1].stopped = false
    refreshCapacity(p)
    expect(serviceDispute(x, 100, p)).toBe(1)
    expect(firm.strike).toBeCloseTo(0.4)
    expect(coop.strike).toBe(0)
    expect(productionShare(p, p.lots[0])).toBeCloseTo(7 / 8.8)
    expect(p.active).toBe(1)
    const old = structuredClone(p)
    expect(productionShare(old, old.lots[0])).toBeCloseTo(7 / 8.8)
  },
)

it('transfers neither neighbouring cash nor earmarked advances to a new operator', () => {
  const { p, x, coop, firm } = fixture('農場', 3)
  x.reserves = 100
  coop.reserves = 70
  coop.advanced = 35
  firm.reserves = 30
  splitLot(p, '', 'B', 2)
  syncEmployers(p, x)
  expect(p.lots.map((l) => l.employer!.reserves)).toEqual([60, 30, 10])
  expect(p.lots.map((l) => l.employer!.workers)).toEqual([50, 30, 20])
})

it('posts regional pay at each workplace once and retains local balances', () => {
  const { w, b, x, firm } = fixture('製鋼所', 15)
  const other = w.bases.b19
  const sites = [b, other]
  for (const site of sites) {
    site.industry = 1
    site.factories = ['製鋼所']
    site.facilities = []
  }
  other.businesses = { 製鋼所: { ...x, reserves: 50 } }
  other.labor = { ...b.labor! }
  const { market } = openDistrict(sites)
  prepareRegionalFirms(market, sites)
  const pooled = market.businesses!.製鋼所
  settleGoods(market, '製鋼所', pooled)
  expect(pooled.arrears).toBeCloseTo(30)
  expect(pooled.disbursed).toBeCloseTo(170)
  expect(b.labor!.payroll).toBe(70)
  expect(other.labor.payroll).toBe(100)
  expect(firm.reserves).toBe(0)
  expect(other.businesses.製鋼所.reserves).toBeCloseTo(50)
  expect(pooled.reserves).toBeCloseTo(74)
})

it('does not settle a failed operator out of the cooperative payroll', () => {
  const { b, x, firm, coop } = fixture('製鋼所', 15)
  settleGoods(b, '製鋼所', x)
  clearGoodsClaims(b, '製鋼所', x, true)
  expect(firm.arrears).toBe(0)
  expect(x.writtenOffWages).toBe(30)
  expect(coop.reserves).toBeCloseTo(24)
  expect(x.reserves).toBeCloseTo(24)
})
