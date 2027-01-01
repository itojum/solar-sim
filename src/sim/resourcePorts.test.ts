import { expect, it } from 'vitest'
import { invalidateBases } from './baseIndex'
import { empty, resources } from './core'
import { survey } from './lines'
import type { Market } from './market'
import { resourcePorts } from './resourcePorts'
import type { Base, World } from './types'

function setup(count: number) {
  const w = { bases: {} } as World
  function add(bodyId: string, kind: Base['kind'] = 'city') {
    const id = 'b' + Object.keys(w.bases).length
    return w.bases[id] = { id, ownerId: 'f0', bodyId, kind } as Base
  }
  const origin = add('earth')
  const ports = Array.from({ length: count }, (_, i) => {
    add('earth')
    return add(['neptune', 'mars', 'moon', 'venus'][i % 4])
  })
  add('mars', 'station')
  const pick = (period: number) =>
    resourcePorts(w, origin, period, resources.map(r => r === 'water'), empty())
  return { w, add, origin, ports, pick }
}

it('skips the local body and stations and preserves small market order', () => {
  for (const n of [0, 1, 16]) {
    const { pick, ports } = setup(n)
    expect(pick(0)).toEqual(ports)
  }
})

it('caps unique visits and eventually surveys every remote port', () => {
  for (const n of [17, 32, 257]) {
    const { w, origin, pick, ports } = setup(n)
    const seen = new Set<Base>()
    for (let period = 0; period < n + 7; period++) {
      const candidates = pick(period)
      expect(new Set(candidates).size).toBe(16)
      expect(candidates).toHaveLength(16)
      for (const b of candidates) if (survey(w, origin, b, period)) seen.add(b)
    }
    expect(seen).toEqual(new Set(ports))
  }
})

it('shares posted demand until a new posting or membership change and survives reload', () => {
  const { w, origin, pick, add } = setup(100)
  const high = add('saturn')
  const next = add('uranus')
  const market = (water: number) => ({
    demand: { ...empty(), water: 10 }, prices: { ...empty(), water },
  } as Market)
  w.markets = { saturn: market(5), uranus: market(1) }
  expect(pick(0)).toContain(high)
  expect(pick(0)).not.toContain(next)
  w.markets = { ...w.markets, uranus: market(7) }
  expect(pick(0)).toContain(next)
  const newPort = add('pluto')
  w.markets.pluto = market(9)
  invalidateBases(w)
  expect(pick(0)).toContain(newPort)
  const restored = structuredClone(w)
  expect(resourcePorts(restored, restored.bases[origin.id], 0,
    resources.map(r => r === 'water'), empty())).toEqual(pick(0))
})
