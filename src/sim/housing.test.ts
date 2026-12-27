import { expect, it } from 'vitest'
import { createWorld } from './index'
import {
  auctionHomes,
  finishHousing,
  housingCredit,
  housingOutput,
  settleHousing,
} from './housing'
import { usableCapacity } from './habitat'
import { openBank } from './credit'

function setup() {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  f.bank = openBank()
  const cash = () => b.households!.groups.reduce((n, g) => n + g.savings, 0)
  return { b, f, h: b.housing!, cash }
}
it('conserves deposits, imputes owner occupancy and excludes price gains from output', () => {
  const { b, f, h, cash } = setup()
  const before = cash()
  settleHousing(b, f, false)
  expect(h.cash).toBeGreaterThan(0)
  expect(cash()).toBeCloseTo(before, 4)
  h.ownership = 1
  settleHousing(b, f, false)
  expect(h.cash).toBe(0)
  const service = housingOutput(b),
    room = housingCredit(b, 0)
  expect(service).toBeGreaterThan(0)
  h.price *= 2
  expect(housingOutput(b)).toBe(service)
  expect(housingCredit(b, 0)).toBeCloseTo(2 * room)
  expect(cash()).toBeCloseTo(before, 4)
})
it('delays private completions, and loss of utility access never erases occupants', () => {
  const { b, f, h } = setup()
  b.capacity = b.population
  const old = b.population
  h.pending = 500
  h.months = 2
  finishHousing(b, f)
  expect(b.capacity).toBe(old)
  finishHousing(b, f)
  expect(b.capacity).toBe(old + 500)
  b.infrastructure!.coverage = 0
  expect(usableCapacity(b, f)).toBeLessThan(old)
  expect(b.population).toBe(old)
})
it('reprices collateral on a rate shock and can only recover funded bids', () => {
  const { b, f, h, cash } = setup()
  h.price = h.rent * 250
  h.expectation = 0.1
  f.bank!.rate = 0.2
  const before = h.price
  settleHousing(b, f, true)
  expect(h.price).toBeLessThan(before)
  const balance = cash()
  const proceeds = auctionHomes(b, 100)
  expect(proceeds).toBeGreaterThan(0)
  expect(balance - cash()).toBeCloseTo(proceeds, 4)
  for (const g of b.households!.groups) g.savings = 0
  expect(auctionHomes(b, 100)).toBe(0)
})

it('bases opening rent on local payroll per resident with a floor and ceiling', () => {
  const { b, f } = setup()
  b.labor!.reference = 1
  b.capacity = b.population / 0.9
  b.infrastructure!.coverage = 1
  for (const [earnings, expected] of [
    [0, 0.036],
    [1, 0.18],
    [4, 0.45],
  ]) {
    Reflect.deleteProperty(b, 'housing')
    b.labor!.payroll = earnings * b.population
    settleHousing(b, f, false)
    expect(b.housing?.rent).toBeCloseTo(expected)
  }
})
