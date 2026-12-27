import { expect, it } from 'vitest'
import { orbitFixture } from './orbitalFixture'
import {
  connectOrbit,
  beamPower,
  flightSaving,
  recoveredMetal,
} from './orbitalService'
import { dispatchGrid } from './grid'
import { batchDays } from './operationBatch'

it('replaces metered thermal fuel without duplicating grid production', () => {
  const { w, p } = orbitFixture()
  const other = structuredClone(p)
  const link = connectOrbit(p, 10, 1)
  dispatchGrid(p, w.day)
  dispatchGrid(other, w.day)
  expect(link.gridFuel).toBeGreaterThan(0)
  expect(p.stock.fuel - other.stock.fuel).toBeCloseTo(link.gridFuel)
  expect(p.grid!.firm + p.grid!.solar).toBeCloseTo(
    other.grid!.firm + other.grid!.solar,
  )
  expect(batchDays(p, w.day)).toBe(1)
})
it('limits output by sunlight, crew and actual loads and suspends under blockade', () => {
  const { p } = orbitFixture()
  const link = connectOrbit(p, 30, 1)
  expect(beamPower(p, 2, 100, 0)).toBeCloseTo(50 / 3.4)
  expect(beamPower(p, 1, 0, 0)).toBe(0)
  expect(flightSaving(p, 1000)).toBe(1)
  expect(recoveredMetal(p, 1000)).toBe(2)
  expect(link.freightFuel + link.hullMetal).toBe(0)
  p.blockade = 'enemy'
  expect(
    beamPower(p, 1, 100, 0) + flightSaving(p, 100) + recoveredMetal(p, 100),
  ).toBe(0)
})
