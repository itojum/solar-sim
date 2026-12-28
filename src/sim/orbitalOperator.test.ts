import { newHouseholds } from './households'
import { it, expect } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import { payOrbitService, closeOrbitOrders } from './orbitalOperator'
import { corporateTax } from './tax'
import type { World } from './types'

it('separates funded orbital operating fees from equity distributions across save and restore', () => {
  const { w, p, f, d } = orbitFixture()
  p.plots = {}
  p.businesses = {}
  p.households ??= newHouseholds()
  const payer = { reserves: 100 }
  const cash = f.budget!.reserves
  expect(payOrbitService(w, d, 200, payer)).toBe(0)
  expect(payOrbitService(w, d, 100, payer)).toBe(5)
  expect(payer.reserves).toBe(0)
  expect(f.budget!.reserves).toBeCloseTo(cash + 95)
  expect(d.operator?.reserves).toBe(5)
  const copy: World = JSON.parse(JSON.stringify(w))
  const host = copy.bases[p.id]
  closeOrbitOrders(copy)
  closeOrbitOrders(copy)
  const x = host.businesses!.軌道運営
  expect(x.revenue).toBe(5)
  expect(
    host.dividends! - (p.dividends ?? 0) + x.reserves + corporateTax(x.profit),
  ).toBeCloseTo(5)
  expect(copy.orbitalDepots![p.id].operator!.reserves).toBe(0)
})
it('respects the funded project reserve before charging the operator', () => {
  const { w, d, p } = orbitFixture()
  p.plots = {}
  d.project = { construction: 20, reserves: 0, target: 100, payouts: 0 }
  const payer = { reserves: 100 }
  expect(payOrbitService(w, d, 100, payer)).toBe(0)
  expect(d.project.reserves).toBe(100)
  expect(d.operator).toBeUndefined()
})
it('reconciles gross project receipts with operator bills, including a returned order', () => {
  const { w, d, p } = orbitFixture()
  p.plots = {}
  d.project = { construction: 20, reserves: 100, target: 100, payouts: 0 }
  d.colony = { outlay: 20 } as NonNullable<typeof d.colony>
  const payer = { reserves: 100 }
  expect(payOrbitService(w, d, 100, payer)).toBe(5)
  const used = () => d.project!.reserves + d.project!.payouts + d.colony!.outlay
  expect(d.colony.outlay).toBe(25)
  expect(used()).toBe(220)
  p.status = 'abandoned'
  closeOrbitOrders(w)
  expect(d.colony.outlay).toBe(20)
  expect(used()).toBe(220)
})
