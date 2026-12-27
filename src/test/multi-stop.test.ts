import { expect, it } from 'vitest'
import { deliver, dispatch } from '../../scripts/multi-stop'
import { moons } from '../data/moons'
import { START_DAY } from '../sim/core'

const orders = Object.keys(moons).map((to) => ({ to, water: 24 }))

it('delivers each share at its own port and returns empty', () => {
  const small = [
    { to: 'phobos', water: 24 },
    { to: 'deimos', water: 24 },
  ]
  const plan = dispatch(small, START_DAY, 'nearby')
  expect(plan.voyages).toHaveLength(1)
  const { legs } = plan.voyages[0]
  expect(legs.map((l) => l.load)).toEqual([48, 24, 0])
  expect(legs.map((l) => l.route.to)).toEqual(['phobos', 'deimos', 'earth'])
  expect(deliver(plan, START_DAY).inventory).toEqual(
    new Map([
      ['phobos', 24],
      ['deimos', 24],
    ]),
  )
  legs[1].load = 48
  expect(() => deliver(plan, START_DAY)).toThrow('積荷')
})

it('leaves two orders separate when only one fits', () => {
  const pair = [
    { to: 'phobos', water: 40 },
    { to: 'deimos', water: 40 },
  ]
  expect(dispatch(pair, START_DAY, 'nearby').voyages).toHaveLength(2)
  expect(() =>
    dispatch([{ to: 'phobos', water: 65 }], START_DAY, 'direct'),
  ).toThrow('単独往復不可')
})

it('limits candidate work and delivery delays while conserving every order', () => {
  const direct = dispatch(orders, START_DAY, 'direct')
  const single = deliver(direct, START_DAY)
  const due = new Map(
    direct.voyages.map((v) => [v.stops[0].to, v.legs[0].route.arrive]),
  )
  for (const mode of ['nearby', 'all'] as const) {
    const plan = dispatch(orders, START_DAY, mode)
    const row = deliver(plan, START_DAY)
    expect(row.inventory).toEqual(single.inventory)
    expect(row.fuel).toBeLessThanOrEqual(single.fuel)
    if (mode === 'nearby')
      expect(row.candidates).toBeLessThanOrEqual(3 * orders.length)
    for (const v of plan.voyages) {
      expect(v.stops.length).toBeLessThanOrEqual(2)
      for (const [i, stop] of v.stops.entries()) {
        expect(v.legs[i].route.arrive).toBeLessThanOrEqual(
          due.get(stop.to)! + (i ? 30 : 0),
        )
        expect(v.legs[i + 1].route.depart).toBeGreaterThan(
          v.legs[i].route.arrive,
        )
      }
    }
  }
})
