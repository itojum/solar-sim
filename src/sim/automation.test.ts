import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { staffingRatio } from './automation'
import { serviceVolume } from './accounts'
import { serviceWork } from './services'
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
    for (let lv = 2; lv <= 5; lv++)
      expect(staffingRatio(name, lv)).toBeLessThan(staffingRatio(name, lv - 1))
  }
  expect(staffingRatio('採掘場', 5)).toBeCloseTo(0.15)
  expect(staffingRatio('介護', 5)).toBeCloseTo(0.8)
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
  const before = total()
  a.serviceMarket!.情報通信.remoteOut += 1000
  b.serviceMarket!.情報通信.remoteIn += 1000
  expect(total()).toBeCloseTo(before, 4)
})
