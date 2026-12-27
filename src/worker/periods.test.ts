import { it, expect } from 'vitest'
import { createWorld, step } from '../sim'
import {
  averagedWorld,
  captureClosing,
  summarize,
  type Closing,
} from './periods'
import { creditAmount } from '../ui/credits'

it('averages the last 12 closings, not deposits, debt, current inventory or plans', () => {
  const w = createWorld(2026),
    rows: Closing[] = []
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0,
    f = w.factions.f0
  for (let i = 1; i <= 13; i++) {
    b.businesses!.農場.workers = i * 4
    f.accounts!.services = i * 20
    f.accounts!.exports = i * 100
    f.accounts!.outgoing[3] = i * 100
    f.budget!.income = i * 10
    f.budget!.debt = i * 1000
    b.businesses!.浄水施設.profit = i
    b.plant!.stock[3] = i * 20
    b.plant!.price[3] = i
    b.plant!.made[3] = i
    b.plant!.plan![3] = i + 3
    rows.push(captureClosing(w))
  }
  const mean = summarize(JSON.parse(JSON.stringify(rows.slice(-12))))
  const avg = averagedWorld(w, mean)
  expect(avg.factions.f0.accounts?.exports).toBe(750)
  expect(avg.factions.f0.accounts?.services).toBe(150)
  expect(avg.bases.b0.labor?.periodFarmWorkers).toBe(30)
  rows[1].lb0.pop()
  expect(
    averagedWorld(w, summarize(rows.slice(-12))).bases.b0.labor
      ?.periodFarmWorkers,
  ).toBeNull()
  rows[1].af0.length = 12
  expect(
    averagedWorld(w, summarize(rows.slice(-12))).factions.f0.accounts?.services,
  ).toBeUndefined()
  expect(avg.factions.f0.accounts?.outgoing[3]).toBe(750)
  expect(avg.factions.f0.budget?.income).toBe(75)
  expect(avg.factions.f0.budget?.debt).toBe(13000)
  expect(avg.bases.b0.businesses!.浄水施設.profit).toBe(7.5)
  expect(avg.bases.b0.plant!.stock[3]).toBe(260)
  expect(avg.bases.b0.plant!.plan![3]).toBe(16)
  expect(avg.bases.b0.plant!.periodGross![3]).toBeCloseTo((819 - 1) / 12)
  expect(b.businesses!.浄水施設.profit).toBe(13)
  expect(f.accounts!.exports).toBe(1300)
  expect(b.plant!.price[3]).toBe(13)
})
it('does not treat time before construction as zero production', () => {
  const report = summarize([{}, { plant: [4, 22] }, { plant: [6, 10] }])
  expect(report.mean.plant).toEqual([5, 16])
})
it('shows amounts that round away as a plain zero', () => {
  expect(creditAmount(0)).toBe('0')
  expect(creditAmount(3e-250)).toBe('0')
  expect(creditAmount(-1e-245)).toBe('0')
})
