import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { prepareServices } from './services'
import { closeAllPlots } from './closeAllPlots'
import { cooperative, splitLot } from './plots'
import { openBank } from './credit'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import type { Business } from './types'

function shop(): Business {
  return {
    capacity: 100,
    state: '稼働',
    reason: '',
    rate: 1,
    reserves: 500,
    profit: 20,
    revenue: 70,
    losses: 0,
    payroll: 8,
  }
}

it('closes goods, services and contracts together, including late collateral and a legacy year', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026),
    b = w.bases.b0
  b.factories = ['製鋼所']
  b.businesses = { 製鋼所: shop(), 情報通信: shop(), 貨物輸送: shop() }
  b.plant!.made[15] = 7
  prepareServices(b)
  const m = b.serviceMarket!.情報通信
  m.served = 30
  m.remoteIn = 7
  m.remoteOut = 11
  const p = cooperative(15)
  const service = cooperative(-1)
  b.plots = { 製鋼所: p, 情報通信: service }
  service.track = {
    last: w.day - 30,
    months: 11,
    years: [110, 120, 130],
    profit: 140,
  }
  p.accounts = {
    co0: {
      stock: 0,
      value: 0,
      afloat: 0,
      transit: 0,
      arrived: 0,
      accepted: 0,
      cost: 12,
      sales: 35,
      margin: 23,
    },
  }
  expect(splitLot(p, '', 'co0', 3)).toBe(true)
  p.lots[1].method = '省電力'
  p.lots[0].employer = { ...shop(), staffOnDuty: 2, payroll: 6 }
  p.lots[1].employer = { ...shop(), staffOnDuty: 1, payroll: 2, strike: 0.25 }
  const bank = (w.factions[b.ownerId].bank = openBank())
  for (const name of ['製鋼所', '貨物輸送']) {
    bank.book.push({
      name,
      base: b.id,
      bridge: true,
      principal: 5,
      balance: 5,
      rate: 0,
      missed: 0,
      stake: 0,
      age: 0,
    })
  }
  const reference = structuredClone(w)
  closeAllPlots(reference)
  const wasm = testEngine()
  setEngine(wasm)
  onTestFinished(() => setEngine(undefined))
  closeAllPlots(w)
  expect(wasm.world!.counts[74]).toBe(1)
  expect(p.sharedBridge).toBe(5)
  expect(b.plots.貨物輸送.pledged).toBe(5)
  expect(service.track?.years).toEqual([120, 130, 160])
  expect(service.track?.annualSales).toBeUndefined()
  expect(b.plots).toEqual(reference.bases.b0.plots)
  closeAllPlots(w)
  expect(b.plots).toEqual(reference.bases.b0.plots)
})

it('決算の間に完済した工場と新設した輸送権の担保を外し、保存復帰と揃える', () => {
  const w = coldWorld(0)
  const b = w.bases.b0
  b.businesses = { 製鋼所: shop(), 貨物輸送: shop() }
  b.factories = ['製鋼所']
  b.plots = { 製鋼所: cooperative(15) }
  const bank = (w.factions[b.ownerId].bank = openBank())
  for (const name of ['製鋼所', '製鋼所', '貨物輸送']) {
    bank.book.push({
      name, base: b.id, bridge: true, principal: 5, balance: 5,
      rate: 0, missed: 0, stake: 0, age: 0,
    })
  }
  closeAllPlots(w, true)
  expect(b.plots.製鋼所.sharedBridge).toBe(10)
  expect(b.plots.貨物輸送.pledged).toBe(5)
  bank.book = []
  w.day += 30
  const restored = structuredClone(w)
  closeAllPlots(w, true)
  closeAllPlots(restored, true)
  expect(b.plots).toEqual(restored.bases.b0.plots)
  expect(b.plots.製鋼所.sharedBridge).toBeUndefined()
  expect(b.plots.製鋼所.pledged).toBe(0)
  expect(b.plots.貨物輸送.pledged).toBe(0)
  b.plots.製鋼所.pledged = 4
  w.day += 60
  closeAllPlots(w, true)
  expect(b.plots.製鋼所.pledged).toBe(0)
})
