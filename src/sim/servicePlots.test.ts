import { expect, it } from 'vitest'
import { WorkplaceColumns } from './workplaceColumns'
import { coldWorld } from './index'
import { splitLot, type Lot } from './plots'
import { prepareServices, services, supplies } from './services'
import {
  closeServicePlots,
  serviceDispute,
  serviceHiringDelay,
  payServiceEmployers,
  serviceStaff,
  type Employer,
} from './servicePlots'
import { reviewBusiness } from './turnaround'
import { taxByOwner } from './tax'
import type { Business } from './types'
function setup() {
  const w = coldWorld(0),
    b = w.bases.b0
  b.serviceDemand = b.population * 0.03
  b.businesses = {}
  for (const name of services) {
    const x: Business = {
      state: '稼働',
      reason: '',
      rate: 1,
      profit: 10,
      losses: 0,
      workers: 100,
      payroll: 100,
      wage: 1,
      reserves: 0,
      capacity: 500,
      revenue: 125,
      cost: 115,
    }
    b.businesses[name] = x
  }
  prepareServices(b)
  w.day += 30
  closeServicePlots(w)
  const p = b.plots!.情報通信,
    x = b.businesses.情報通信
  const employers = () =>
    p.lots.map((l) => (l as Lot & { employer: Employer }).employer)
  return { w, b, p, x, employers }
}
it('registers each non-storable service once per close and excludes remote purchases', () => {
  const { w, b, p } = setup()
  const m = b.serviceMarket!.情報通信
  m.served = 80
  m.remoteIn = 50
  m.remoteOut = 5
  m.clients = undefined
  w.day += 30
  closeServicePlots(w)
  closeServicePlots(w)
  for (const name of services) expect(b.plots![name].streak).toBe(2)
  expect(p.lots[0].made).toBe(35)
  expect(p.lots[0].sales).toBe(125)
  expect(p.accounts).toBeUndefined()
})
it('settles each payroll and taxes only positive operator profits, keeping stopped staff on payroll', () => {
  const { w, b, p, x, employers } = setup()
  splitLot(p, '', 'co0', 3)
  serviceDispute(x, 100, p)
  p.lots[1].stopped = true
  expect(serviceStaff(b, '情報通信', x)).toBe(70)
  payServiceEmployers(b, '情報通信', x, 70, supplies)
  const [coop, firm] = employers()
  expect(coop.disbursed).toBe(70)
  expect(firm.disbursed).toBe(0)
  expect(coop.arrears).toBe(0)
  expect(firm.arrears).toBe(30)
  expect(x.arrears).toBe(30)
  expect(p.lots.map((l) => l.sales)).toEqual([125, 0])
  expect(coop.profit + firm.profit).toBeCloseTo(x.profit)
  taxByOwner(w)
  expect(x.tax).toBeCloseTo(8)
  expect(x.reserves).toBeCloseTo(32)
  expect(x.disbursed).toBe(70)
})
it('limits a strike and departures to the defaulting employer and preserves positions on ownership changes', () => {
  const { b, p, x, employers } = setup()
  splitLot(p, '', 'co0', 3)
  serviceStaff(b, '情報通信', x)
  const [coop, firm] = employers()
  firm.delinquent = 3
  x.arrears = firm.arrears = firm.payroll = 30
  expect(serviceDispute(x, 100, p)).toBe(1)
  x.workers = 99
  expect(serviceHiringDelay(p, x)).toBeCloseTo(0.9)
  expect(serviceStaff(b, '情報通信', x)).toBeCloseTo(70 + 0.6 * 29)
  expect(coop.strike).toBe(0)
  expect(firm.strike).toBeCloseTo(0.4)
  splitLot(p, '', 'co1', 2)
  serviceStaff(b, '情報通信', x)
  expect(employers().map((e) => e.workers)).toEqual([50, 29, 20])
  expect(employers().map((e) => e.arrears)).toEqual([0, 30, 0])
  const saved = structuredClone(b)
  expect(
    serviceStaff(saved, '情報通信', saved.businesses!.情報通信),
  ).toBeCloseTo(70 + 0.6 * 29)
})

it('does not close paying employers or seize their payroll during a branch workout', () => {
  const { w, b, p, x, employers } = setup()
  splitLot(p, '', 'co0', 3)
  serviceDispute(x, 100, p)
  p.lots[1].stopped = true
  serviceStaff(b, '情報通信', x)
  payServiceEmployers(b, '情報通信', x, 70, supplies)
  const [coop, firm] = employers()
  firm.delinquent = x.delinquent = 24
  x.losses = 24
  const cash = coop.reserves
  reviewBusiness(w, b, '情報通信', x)
  expect(x.state).toBe('稼働')
  expect(x.reserves).toBeCloseTo(cash)
  expect(firm.arrears).toBeCloseTo(30)
  expect(x.reason).toContain('事業者別')
})

it('uses live site employment columns while service employers keep independent payrolls', () => {
  const { b, p, x, employers } = setup()
  splitLot(p, '', 'co0', 3)
  const ledger = new WorkplaceColumns()
  const slot = { id: 7, generation: 1, shop: x, name: '情報通信' }
  x.trainedLimit = 100
  ledger.bind(slot)
  ledger.columns.workers[7] = 80
  ledger.columns.trainedLimit[7] = 60
  expect(serviceStaff(b, '情報通信', x)).toBe(60)
  expect(employers().map((e) => e.workers)).toEqual([56, 24])
  payServiceEmployers(b, '情報通信', x, 60, supplies)
  expect(employers().map((e) => e.payroll)).toEqual([70, 30])
  expect(ledger.columns.workers[7]).toBe(80)
  ledger.release(slot)
  expect(x.workers).toBe(80)
})
