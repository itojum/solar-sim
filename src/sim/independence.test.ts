import { expect, it } from 'vitest'
import { createWorld } from './index'
import { found } from './economy'
import { secede } from './politics'
import { movement } from './observation'
import { layOutWorld } from './shapes'

function colony() {
  const w = createWorld(42),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '新港', 100000)
  Object.assign(b, {
    status: 'stable',
    identity: 69,
    unrest: 57,
    maintenancePaid: 0.8,
  })
  return { w, f, b }
}

it('counts only consecutive reviews, including after save and restore', () => {
  const { w, b, f } = colony()
  const before = Object.keys(w.factions).length
  for (let month = 1; month <= 11; month++) {
    w.day += 30
    secede(w, b, f)
    secede(w, b, f)
    expect(b.independence?.months).toBe(month)
    expect(b.ownerId).toBe(f.id)
  }
  expect(movement(w, b, f)?.[0]).toBe('独立目前')
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  for (const world of [w, copy]) {
    world.day += 30
    const site = world.bases[b.id]
    secede(world, site, world.factions[f.id])
    expect(world.factions[site.ownerId].parentId).toBe(f.id)
    expect(Object.keys(world.factions)).toHaveLength(before + 1)
    expect(site.independence).toBeUndefined()
    expect(site.population).toBe(100000)
  }
})
it.each([
  { population: 99999 },
  { identity: 68 },
  { unrest: 56 },
  { maintenancePaid: 0.79 },
  { status: 'declining' },
  { status: 'evacuating' },
  { blockade: true },
  { unmanned: true },
])('interrupts the campaign for %o', (change) => {
  const { w, b, f } = colony()
  b.independence = { owner: f.id, months: 11, day: w.day - 30 }
  Object.assign(b, change)
  secede(w, b, f)
  expect(b.ownerId).toBe(f.id)
  expect(b.independence).toBeUndefined()
})
it('does not inherit support from another government or a missed review', () => {
  const { w, b, f } = colony()
  b.independence = { owner: 'f1', months: 11, day: w.day - 30 }
  secede(w, b, f)
  expect(b.independence?.months).toBe(1)
  w.day += 60
  secede(w, b, f)
  expect(b.independence?.months).toBe(1)
})
