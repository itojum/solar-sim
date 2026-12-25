import { it, expect } from 'vitest'
import { moons } from '../../data/moons'
import { position } from '../../orbit'
import { satelliteOffset, primaryRadius, band } from './satellites'
import { orientation } from './axis'

it('projects every satellite outside their planets and preserves orbital direction', () => {
  for (const [id, m] of Object.entries(moons)) {
    const offset = (d: number) =>
      satelliteOffset(id, position(id, d), position(m.parent, d))
    const a = offset(9496.5)
    const edge = primaryRadius(m.parent) * (m.parent === 'saturn' ? 2.04 : 1)
    expect(a.length()).toBeGreaterThan(edge + band(id).size)
    const b = offset(9496.5 + m.period / 4)
    const { north, rate } = orientation(m.parent)
    const inclination = a.cross(b).normalize().dot(north) * Math.sign(rate)
    expect(Math.sign(inclination)).toEqual(m.i > 90 ? -1 : 1)
    expect(Math.abs(inclination)).toBeGreaterThan(0.8)
  }
})
import { childrenOf } from '../../data/moons'
import { shape, bodyGeometry } from './shape'
it('reserves separate visual bands outside each primary even at orbital extremes', () => {
  for (const parent of new Set(Object.values(moons).map((m) => m.parent))) {
    let outer = primaryRadius(parent) * (parent === 'saturn' ? 2.04 : 1)
    for (const id of childrenOf(parent)) {
      const { size, weight, mid } = band(id)
      const reach = moons[id].e * weight + size
      expect(mid - reach, id).toBeGreaterThan(outer)
      outer = mid + reach
    }
    expect(outer).toBeLessThan(3.24)
  }
})
it('keeps irregular meshes inside the reserved radius', () => {
  for (const id of Object.keys(shape)) {
    const g = bodyGeometry(id)
    const pos = g.getAttribute('position')
    let greatest = 0
    for (let i = 0; i < pos.count; i++)
      greatest = Math.max(
        greatest,
        Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)),
      )
    expect(greatest).toBeCloseTo(1, 5)
    g.dispose()
  }
})
