import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { staffingRatio, throughputFactor } from './automation'
import { maxEfficiency } from '../data/efficiency'
import { serviceVolume } from './accounts'
import { serviceWork, services } from './services'
import { restoreCalibration } from './calibration'
it('changes task hours only when equipment is installed, at sector specific rates', () => {
  for (const name of [
    '採掘場',
    '医療',
    '介護',
    '造船所',
    '情報通信',
    '電子部品工場',
  ]) {
    expect(staffingRatio(name, 1)).toBe(1)
    for (let lv = 2; lv <= maxEfficiency; lv++)
      expect(staffingRatio(name, lv)).toBeLessThan(staffingRatio(name, lv - 1))
  }
  expect(staffingRatio('採掘場', maxEfficiency)).toBeCloseTo(0.04)
  expect(staffingRatio('介護', maxEfficiency)).toBeCloseTo(0.5)
  // Beyond level V every step cuts staff by the same ratio.
  expect(staffingRatio('製鋼所', 5)).toBeCloseTo(0.59, 2)
  const step = staffingRatio('製鋼所', 6) / staffingRatio('製鋼所', 5)
  expect(staffingRatio('製鋼所', maxEfficiency)).toBeCloseTo(0.08)
  expect(staffingRatio('製鋼所', 10) / staffingRatio('製鋼所', 9)).toBeCloseTo(
    step,
  )
  expect(throughputFactor('製鋼所', 1)).toBe(1)
  expect(throughputFactor('製鋼所', 5)).toBeCloseTo(1.33, 2)
  expect(throughputFactor('製鋼所', maxEfficiency)).toBeCloseTo(4)
  for (let lv = 2; lv <= maxEfficiency; lv++)
    expect(throughputFactor('製鋼所', lv)).toBeGreaterThan(
      throughputFactor('製鋼所', lv - 1),
    )
})
it('keeps real output and physical capacity unchanged for a pure price change', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 60; i++) step(w)
  const b = w.bases.b0
  const volume = () => serviceVolume(b, w.serviceBasePrices!)
  const initial = volume()
  const m = b.serviceMarket!.医療
  const capacity = () => serviceWork(b, '医療', 1, 40).output / m.price
  const jobs = capacity()
  m.price *= 2
  expect(capacity()).toBeCloseTo(jobs)
  expect(volume()).toBe(initial)
  m.served *= 0.5
  expect(volume()).toBeLessThan(initial)
  const p = w.serviceBasePrices
  delete w.serviceBasePrices
  restoreCalibration(w, createWorld)
  expect(w.serviceBasePrices).toEqual(p)
})
it('credits remote service volume once at its producing base', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const a = w.bases.b0,
    b = w.bases.b1
  const total = () =>
    serviceVolume(a, w.serviceBasePrices!) +
    serviceVolume(b, w.serviceBasePrices!)
  // Reassign identical work, then compare different producer quality.
  const seller = a.serviceMarket!.情報通信
  const buyer = b.serviceMarket!.情報通信
  buyer.quality = seller.quality
  const before = total()
  a.serviceMarket!.情報通信.remoteOut += 1000
  b.serviceMarket!.情報通信.remoteIn += 1000
  expect(total()).toBeCloseTo(before, 4)
  seller.quality = 2
  buyer.quality = 1
  const changed = total()
  seller.remoteOut += 1000
  buyer.remoteIn += 1000
  const unit = w.serviceBasePrices![services.indexOf('情報通信')]
  expect(total() - changed).toBeCloseTo(1000 * unit, 4)
})

it('keeps the world finite when every workplace runs at the highest level', () => {
  const w = createWorld(2026)
  for (const f of Object.values(w.factions))
    f.tech.automation = f.knowledge!.levels.automation = maxEfficiency
  for (const b of Object.values(w.bases)) {
    if (b.local) b.local.levels.automation = maxEfficiency
    for (const x of Object.values(b.equipment ?? {}))
      x.levels.automation = maxEfficiency
  }
  // Inspect at a closing so even newly established sites have accounts.
  for (let i = 0; i < 420; i++) step(w)
  for (const b of Object.values(w.bases)) {
    expect(Number.isFinite(b.accounts!.gdp)).toBe(true)
    expect(b.population).toBeGreaterThan(0)
    for (const x of Object.values(b.businesses!))
      expect(Number.isFinite(x.reserves + x.profit)).toBe(true)
  }
  expect(w.bases.b0.businesses!.農場.method).toBe('効率レベルⅩ')
})
