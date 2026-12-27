import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import {
  merchantFlow,
  payOffice,
  planOffice,
  procurementShare,
} from './merchantOffice'
import { layOutWorld } from './shapes'
import { recruit } from './labor'

it('opens on trade after loading an old world, closes after six idle periods and can reopen', () => {
  const w = createWorld(0)
  const b = w.bases.b0
  expect(b.office).toBeUndefined()
  merchantFlow(b).exports = 300
  planOffice(b, w.day)
  recruit(b, 1)
  const x = b.businesses!.商社
  expect(x.jobs).toBeGreaterThan(0)
  expect(b.office!.posts).toBe(20)
  b.merchants = 100
  payOffice(b, 0)
  expect(b.merchants).toBeCloseTo(100 - x.payroll! - 0.3)
  for (let i = 1; i <= 6; i++) planOffice(b, w.day + 30 * i)
  expect(x.state).toBe('閉鎖')
  expect(x.workers).toBe(0)
  merchantFlow(b).imports = 150
  planOffice(b, w.day + 210)
  expect(x.state).toBe('稼働')
  b.unmanned = true
  planOffice(b, w.day + 240)
  expect(b.office).toBeUndefined()
  expect(procurementShare(b)).toBe(1)
})

it('counts only paid wages in household payroll and gives arrears priority over rent', () => {
  const b = createWorld(0).bases.b0
  merchantFlow(b).purchases = 150
  planOffice(b, 1)
  recruit(b, 1)
  const x = b.businesses!.商社
  x.payroll = 12
  b.labor!.payroll = 100
  b.merchants = 5
  payOffice(b, 0)
  expect(b.labor!.payroll).toBe(93)
  expect(x.arrears).toBe(7)
  expect(b.office!.last!.rent).toBe(0)
  b.merchants = 19
  b.labor!.payroll = 100
  payOffice(b, 0)
  expect(x.arrears).toBe(0)
  expect(b.merchants).toBe(0)
  expect(b.labor!.payroll).toBe(107)
})

it('resumes with open offices and pending orders', () => {
  const w = createWorld(2026)
  merchantFlow(w.bases.b0).imports = 300
  for (let i = 0; i < 30; i++) step(w)
  expect(w.bases.b0.businesses!.商社).toBeDefined()
  const copy = JSON.parse(JSON.stringify(w)) as typeof w
  layOutWorld(copy)
  for (let i = 0; i < 30; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(copy) === JSON.stringify(w)).toBe(true)
})
