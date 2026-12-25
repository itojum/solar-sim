import { it, expect } from 'vitest'
import { compressedRadius } from './system'
it('keeps projection continuous and increasing through inner and outer planetary orbits', () => {
  let previous = 0
  for (let i = 1; i <= 32000; i++) {
    const r = compressedRadius(i / 1000)
    expect(r > previous && r - previous < 0.00036).toBe(true)
    previous = r
  }
})
import { camera } from './projection'
import { diskRadius, kmAU } from './physical'
import { flight } from './flights'
import { elementsAt, orbitPath, plan, position, propagate } from '../orbit'
it('projects direct planetary motion counterclockwise from ecliptic north', () => {
  const top = camera(0, 1, 0)
  for (const id of [
    'mercury',
    'venus',
    'earth',
    'mars',
    'jupiter',
    'saturn',
    'uranus',
    'neptune',
    'pluto',
  ]) {
    const [x, y] = top(position(id, 9496.5)),
      [a, b] = top(position(id, 9497.5))
    expect(x * b - y * a).toBeLessThan(0)
    const el = elementsAt(id, 9496.5),
      near = el.a * (1 - el.e),
      far = el.a * (1 + el.e)
    expect(compressedRadius(far) / compressedRadius(near)).toBeCloseTo(
      far / near,
      9,
    )
  }
})
it('shows Pluto inclined and closer to the Sun at perihelion than Neptune', () => {
  const el = elementsAt('pluto', 9496.5)
  const side = camera(Math.PI / 2 - (el.node * Math.PI) / 180, 0, 0)
  const point = orbitPath('pluto', 9496.5)
    .map(side)
    .find((p) => Math.abs(p[0]) > 10)!
  expect(
    (Math.abs(Math.atan(point[1] / point[0])) * 180) / Math.PI,
  ).toBeCloseTo(17.141, 3)
  expect(el.a * (1 - el.e)).toBeLessThan(elementsAt('neptune', 9496.5).a)
})
it('uses one real scale for disks and distances at any zoom', () => {
  for (const pixels of [7, 250, 1e6]) {
    expect((diskRadius('sun', pixels) * kmAU) / pixels).toBeCloseTo(695700)
    expect(diskRadius('sun', pixels) / diskRadius('earth', pixels)).toBeCloseTo(
      109.2,
      1,
    )
    expect(
      diskRadius('sun', pixels) / diskRadius('jupiter', pixels),
    ).toBeCloseTo(9.95, 2)
  }
})
it('splits a route at the propagated position rather than the nearest sample', () => {
  for (const to of ['moon', 'mars', 'pluto']) {
    const route = plan('earth', to, 9496.5, 75)!
    expect(flight(route, route.depart).before).toHaveLength(0)
    const d = (route.arrive - route.depart) * 0.371
    const f = flight(route, route.depart + d)
    const expected = propagate(route.r1, route.v1, d)
    f.now.forEach((x, i) => expect(x).toBeCloseTo(expected[i], 8))
    const last = flight(route, route.arrive)
    expect(last.after).toHaveLength(0)
    last.now.forEach((x, i) =>
      expect(x).toBeCloseTo(position(to, route.arrive)[i], 7),
    )
  }
})
