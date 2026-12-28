import { reviewServices, supplies } from './services'
import { expect, it } from 'vitest'
import { closeActivityPlots } from './activityPlots'
import { beginContracts, retainContract } from './contractWork'
import { coldWorld, createWorld } from './index'
import { settleHousing } from './housing'
import { splitLot, refreshCapacity } from './plots'
import { corporateTax } from './tax'

it('allocates the local contract exactly once and excludes stopped rights', () => {
  const w = coldWorld(2026),
    b = w.bases.b0
  b.businesses = {}
  b.plots = {}
  expect(retainContract(b, '貨物輸送', 0)).toBe(0)
  const fee = retainContract(b, '貨物輸送', 100)
  const shop = b.businesses.貨物輸送
  expect(fee).toBeCloseTo(shop.reserves + corporateTax(shop.profit))
  closeActivityPlots(w)
  const p = b.plots.貨物輸送
  expect(p.streak).toBe(1)
  expect(splitLot(p, '', 'co0', 3)).toBe(true)
  closeActivityPlots(w)
  expect(p.streak).toBe(1)
  w.day += 30
  beginContracts(b)
  retainContract(b, '貨物輸送', 100)
  closeActivityPlots(w)
  expect(p.lots[1].sales).toBeCloseTo(30)
  expect(p.lots[1].made).toBe(0)
  p.lots[1].stopped = true
  refreshCapacity(p)
  w.day += 30
  beginContracts(b)
  retainContract(b, '貨物輸送', 100)
  closeActivityPlots(w)
  expect(p.lots[1].sales).toBe(0)
  expect(p.lots[0].sales).toBeCloseTo(70)
  w.day += 30
  beginContracts(b)
  closeActivityPlots(w)
  expect(p.streak).toBe(0)
  expect(p.lots[0].sales).toBe(0)
})

it('never pays managers with imputed rents or asset revaluations', () => {
  const w = createWorld(0),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  b.plots = {}
  const h = b.housing!
  const savings = () =>
    b.households!.groups.reduce((sum, g) => sum + g.savings, 0)
  const cash = savings()
  settleHousing(b, f, false)
  const x = b.businesses!.住宅管理
  expect(x.revenue).toBeCloseTo(0.04 * h.cash)
  expect(savings() + x.reserves + corporateTax(x.profit)).toBeCloseTo(cash, 4)
  beginContracts(b)
  h.ownership = 1
  settleHousing(b, f, false)
  expect(h.imputed).toBeGreaterThan(0)
  expect(x.revenue).toBe(0)
})

it('accounts for a collapse in orders from operating cash only', () => {
  const w = coldWorld(0),
    b = w.bases.b0
  b.plots = {}
  b.businesses = {}
  retainContract(b, '建設', 100)
  const x = b.businesses.建設
  const opening = x.reserves
  beginContracts(b)
  const charge = retainContract(b, '建設', 0.1)
  expect(x.profit).toBeLessThan(0)
  expect(charge).toBeCloseTo(x.reserves - opening)
  expect(x.reserves).toBeGreaterThanOrEqual(0)
})

it('earns fees only from delivered research licences', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  b.plots = {}
  const school = b.businesses!['教育・職業訓練']
  b.businesses = { '教育・職業訓練': school }
  school.state = '稼働'
  const m = b.serviceMarket!['教育・職業訓練']
  Object.assign(m, {
    served: 50,
    price: 1,
    remoteIn: 0,
    remoteIncome: 0,
    clients: { sales: 0, supplied: 0, budget: 100, bought: 0, received: 0 },
  })
  reviewServices(b, true)
  expect(b.businesses.受託研究).toBeUndefined()
  m.clients!.sales = 10
  reviewServices(b, true)
  expect(b.businesses.受託研究.revenue).toBeCloseTo(supplies * 10)
  expect(school.revenue).toBe(60)
})
