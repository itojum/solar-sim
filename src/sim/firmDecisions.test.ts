import { expect, it } from 'vitest'
import {
  Action,
  FirmDecisions,
  decisionReason,
  orderFlags,
} from './firmDecisions'

function open() {
  return new FirmDecisions(['closed', 'mill', 'yard'], { mill: [], yard: [] })
}

it('keeps register IDs across gaps and respects the ninth loss cash boundary', () => {
  const plans = open(),
    a = plans.columns
  expect(plans.ids.closed).toBeUndefined()
  expect(plans.ids.mill).toBe(1)
  expect(plans.ids.yard).toBe(2)
  for (const id of [1, 2]) {
    a.profit[id] = -1
    a.rate[id] = 1
    a.losses[id] = 8
  }
  expect(plans.operate(1, 12, 2, 0)).toBe(Action.stop)
  expect(plans.operate(2, 12.01, 2, 0)).toBe(Action.cut)
  expect(Array.from(a.rate)).toEqual([0, 0, 0.85])
  expect(a.losses[1]).toBe(9)
})

it('distinguishes a hearing from a paid restart, a rescue order and a buyout', () => {
  const plans = open(),
    a = plans.columns
  a.losses[1] = a.losses[2] = 23
  a.profit[1] = a.profit[2] = -1
  const restart = orderFlags(false, true, false)
  expect(plans.operate(1, 0, 0, restart)).toBe(Action.hearing)
  expect(plans.operate(2, 1, 0, restart)).toBe(Action.restart)
  const protect = orderFlags(true, false, false)
  expect(plans.operate(1, 0, 0, protect)).toBe(Action.protect)
  plans.acquire(2, 0.5)
  expect(plans.operate(2, 1, 0, restart)).toBe(Action.cover)
  expect(a.losses[2]).toBe(1)
  expect(a.rate[2]).toBe(0.5)
})

it('reserves only the larger line budget and caps robot spending separately', () => {
  const plans = open(),
    a = plans.columns
  a.profit[1] = 50
  a.openings[1] = 200
  a.workers[1] = 10
  a.payroll[1] = 100
  expect(plans.retain(1, 36, 12, true, 10, 0.5)).toBeCloseTo(39.6)
  expect(plans.retain(1, 36, 40, true, 10000, 0.5)).toBe(40)
  expect(plans.retain(1, 36, 0, false, 10, 0)).toBe(0)
  // Fully staffed, but worn-out cells still need replacing.
  a.openings[1] = 10
  a.robotUnits[1] = 1
  expect(plans.retain(1, 36, 12, true, 10, 0.5)).toBeCloseTo(36.1)
})

it('counts paid grants and gives wage arrears precedence over a mandate', () => {
  const plans = open(),
    a = plans.columns
  a.profit[1] = -10
  a.losses[1] = 8
  a.rate[1] = 0.3
  plans.basic(1, 10, 0, 0, false, false, Action.mandate, 0.8)
  expect(a.losses[1]).toBe(0)
  expect(a.rate[1]).toBe(0.8)
  expect(decisionReason(a.action[1], '', '復旧')).toBe(
    '期限付き公共サービス・復旧',
  )
  plans.basic(1, 0, 0, 2, false, false, Action.public, 1)
  expect(a.rate[1]).toBe(0.8)
  expect(a.action[1]).toBe(Action.cover)
})
