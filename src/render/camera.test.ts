import { expect, it } from 'vitest'
import { orbitCamera } from './system'
import { camera } from './projection'
import type { Vec3 } from '../orbit'

const star: Vec3 = [3, -2, 4]
it('retains preset directions and completes a full orbit in either axis', () => {
  for (const pitch of [0, Math.asin(0.49), Math.PI / 2]) {
    const expected = camera(-0.3, Math.sin(pitch), 0.1)(star)
    for (const [x, y] of [
      [0, 0],
      [2 * Math.PI, 0],
      [0, 2 * Math.PI],
    ]) {
      orbitCamera(
        -0.3 + x,
        pitch + y,
        0.1,
      )(star).forEach((p, i) => expect(p).toBeCloseTo(expected[i], 8))
    }
  }
})
it('passes through either ecliptic pole without mirroring or jumping', () => {
  for (const pole of [Math.PI / 2, -Math.PI / 2]) {
    const before = orbitCamera(0.3, pole - 0.001, 0.2)(star)
    const after = orbitCamera(0.3, pole + 0.001, 0.2)(star)
    const center = orbitCamera(0.3, pole, 0.2)(star)
    after.forEach((n, i) => {
      expect(Math.abs(n - before[i])).toBeLessThan(0.012)
      expect((n + before[i]) / 2).toBeCloseTo(center[i], 5)
    })
  }
})

import { renderClock, wheelFactor } from './close/motion'
it('interpolates fractional hours and multi-day steps without predicting beyond worker time', () => {
  const clock = renderClock()
  clock.update(9496.5, false, 100)
  const tenth = 1 / 240
  clock.update(9496.5 + tenth, false, 200)
  expect(clock.read(250)).toBeCloseTo(9496.5 + tenth / 2, 10)
  expect(clock.read(300)).toBeCloseTo(9496.5 + tenth, 10)
  clock.update(9514.5, false, 300)
  expect(clock.read(350)).toBeCloseTo(9505.5 + tenth / 2, 10)
  expect(clock.read(450)).toBe(9514.5)
})
it('retargets smoothly on early updates and snaps to exact paused or loaded dates', () => {
  const clock = renderClock()
  clock.update(300, false, 10)
  clock.update(310, false, 110)
  const current = clock.read(180)
  clock.update(313, false, 180)
  expect(clock.read(180)).toBe(current)
  expect(clock.moving(184)).toBe(true)
  clock.update(313.125, true, 184)
  expect(clock.read(185)).toBe(313.125)
  expect(clock.moving(185)).toBe(false)
  clock.update(200, false, 192)
  expect(clock.read(192)).toBe(200)
})
it('amplifies trackpad pinch and normalizes wheel delta modes', () => {
  expect(wheelFactor(-5, 0, true)).toBeGreaterThan(1.1)
  expect(wheelFactor(-5, 0, true) * wheelFactor(5, 0, true)).toBeCloseTo(1)
  expect(wheelFactor(3, 1, false)).toBe(wheelFactor(48, 0, false))
  expect(wheelFactor(-1000, 0, true)).toBeLessThan(2.2)
})

import { trackingKey } from './system'
import type { Ship } from '../sim/types'
it('refits on landing and return but not ordinary frames from a tracked tour', () => {
  const trip = {
    id: 'trip',
    bodyId: 'earth',
    route: { from: 'earth', to: 'moon', depart: 10, arrive: 12 },
  } as Ship
  const landed = { id: 'trip', bodyId: 'moon' } as Ship
  const back = {
    ...landed,
    route: { from: 'moon', to: 'earth', depart: 20, arrive: 22 },
  } as Ship
  expect(trackingKey(trip, 10)).toBe(trackingKey(structuredClone(trip), 11.5))
  expect(trackingKey(trip, 9)).not.toBe(trackingKey(trip, 10))
  expect(trackingKey(trip, 11)).not.toBe(trackingKey(landed, 12))
  expect(trackingKey(landed, 19)).not.toBe(trackingKey(back, 20))
})
