import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { factoryFor, kiln } from './factories'
import { buildFactory, design } from './industrialPolicy'
import { createWorld } from './index'
import { material } from './materialId'
import { supplySite } from './siteFixture'
import type { World } from './types'

function compare(w: World) {
  const expected = structuredClone(w)
  function month(world: World) {
    const b = world.bases.b0
    buildFactory(world, b, world.factions[b.ownerId])
  }
  month(expected)
  const engine = testEngine()
  setEngine(engine)
  try {
    month(w)
  } finally {
    setEngine(undefined)
  }
  expect(w.bases.b0).toEqual(expected.bases.b0)
  expect(w.factions).toEqual(expected.factions)
  expect(w.chronicle).toEqual(expected.chronicle)
  expect(engine.world!.counts[251]).toBe(1)
  return engine.world!.counts[253]
}

function setup() {
  const w = createWorld(2026),
    b = w.bases.b0
  b.factories = []
  b.status = 'stable'
  b.damage = 0
  b.unrest = 0
  b.maintenancePaid = 1
  b.kit = undefined
  supplySite(b)
  b.factoryProjects = [factoryFor(32)!, kiln, factoryFor(9)!].map(
    (name, i) => ({
      ...design(b, name),
      units: 70 + i,
      months: 4,
      progress: 3.85,
      standing: i === 2 ? 0.5 : 0,
    }),
  )
  b.plant!.prospects = { [material]: { price: 1e9, volume: 1e6 } }
  return { w, b, p: b.plant! }
}

it('keeps the ranked queue across purchases, credit, new investors and commissioning', () => {
  const { w, b } = setup()
  b.externalCapital = 170
  b.labor!.unemployment = 0.01
  b.labor!.staffingGapRate = 0.08
  expect(compare(w)).toBe(3)
  expect(b.factoryProjects).toEqual([])
  expect(b.factories![0]).toBe(kiln)
})

it('stops when the first ranked buyer exhausts material and carries partial work', () => {
  const { w, b, p } = setup()
  p.stock[material] = 0.5
  p.price[material] = 10
  if (p.salePrice) p.salePrice[material] = 10
  expect(compare(w)).toBe(1)
  const projects = b.factoryProjects!
  expect(projects[1].progress).toBeGreaterThan(3.85)
  expect(projects[0].progress).toBe(3.85)
  expect(projects[2].progress).toBe(3.85)
})

it('allows the first kiln from a founding kit and rechecks stability before the next order', () => {
  const { w, b } = setup()
  b.kind = 'colony'
  b.status = 'settling'
  b.kit = 500
  expect(compare(w)).toBe(1)
  expect(b.factories).toEqual([kiln])
  expect(b.factoryProjects).toHaveLength(2)
})

it('prices the queue but makes no purchase under blockade', () => {
  const { w, b } = setup()
  b.blockade = 'f1'
  expect(compare(w)).toBe(0)
  expect(b.factories).toEqual([])
})
