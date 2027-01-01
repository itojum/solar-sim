import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { build } from './facilities'
import { facilityBuild } from './facilityBuild'
import { kiln } from './factories'
import type { Base, Faction, World } from './types'

function site(target: number) {
  function job(target: number) {
    return {
      name: '建設' + target,
      target,
      months: 10,
      spentMonths: 9.5,
      cost: { water: 0.2, metal: 3, energy: 1.2, food: 2, fuel: 1.1 },
      capacityAdded: target === -1 ? 500 : 0,
      industryAdded: target === -2 ? 0.3 : undefined,
    }
  }
  return {
    id: 'port',
    name: '試験港',
    population: 2500,
    capacity: 3000,
    facilities: Array.from({ length: 6 }, (_, i) => ({
      level: 1,
      type: '施設' + i,
    })),
    habitat: { type: '居住区', level: 2 },
    businesses: { 造船所: {} },
    homesite: job(-1),
    slipway: { ...job(5), slips: 3, units: 4 },
    construction: job(target),
    labor: {
      force: 1000,
      reference: 0.3,
      unemployment: 0.005,
      staffingGapRate: 0.04,
    },
    infrastructure: { coverage: 0.82 },
    externalCapital: 100,
    damage: 0.25,
    unrest: 64,
    kit: 3,
    plant: {
      used: Array(100).fill(0),
      stock: Array(100).fill(0),
      price: Array(100).fill(2),
    },
  } as unknown as Base
}

function compare(b: Base) {
  const w = { day: 80, chronicle: [] } as unknown as World
  const f = { id: 'owner' } as Faction
  const expected = structuredClone({ w, b })
  build(expected.w, expected.b, f)
  facilityBuild(testEngine().world!, w, b, f)
  expect({ w, b }).toStrictEqual(expected)
  expect(JSON.stringify({ w, b })).toBe(JSON.stringify(expected))
}

it.each([-1, -2, -4, 2, 5, 6])(
  'closes sequential home, slip and facility projects at target %i',
  (target) => {
    const b = site(target)
    compare(b)
    expect(b.construction).toBeUndefined()
    expect(b.lastInvestment?.name).toBe('建設' + target)
  },
)

it('discards an invalid slipway before spending the limited kit on the next project', () => {
  const b = site(3)
  b.facilities[5].level = 0
  b.kit = 0.025
  compare(b)
  expect(b.slipway).toBeUndefined()
  expect(b.construction!.spentMonths).toBeGreaterThan(9.5)
  expect(b.construction!.spentMonths).toBeLessThan(9.9)
})

it('pauses construction for kiln priority, unrest, damage or missing maintenance', () => {
  for (const change of [
    { factoryProjects: [{ name: kiln }] },
    { unrest: 65 },
    { damage: 0.251 },
    { maintenancePaid: 0.99 },
  ]) {
    const b = site(1)
    Object.assign(b, change)
    compare(b)
    expect(b.kit).toBe(3)
  }
})

it('scales a full installment by labor, capital, and infrastructure', () => {
  const b = site(1)
  b.construction!.spentMonths = 2
  compare(b)
  expect(b.construction!.spentMonths).toBeGreaterThan(2)
})
