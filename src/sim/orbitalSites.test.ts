import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { empty } from './core'
import { equipColony } from './localTech'
import { orbitalDelivery, orbitalSite } from './orbitalSites'
import { position } from '../orbit/kepler'

it('keeps distinct hosts in the same planetary system and excludes unsupported sites', () => {
  for (const [id, system] of [
    ['earth', 'earth'],
    ['moon', 'earth'],
    ['mars', 'mars'],
    ['europa', 'jupiter'],
    ['ganymede', 'jupiter'],
  ]) {
    expect(orbitalSite(id)).toEqual({ bodyId: id, system })
    expect(position(id, 100).every(Number.isFinite)).toBe(true)
  }
  for (const id of [
    'ceres',
    'sun',
    'heliocentric',
    'earth-moon-l1',
    'earth-moon-l2',
    'unknown',
  ])
    expect(orbitalSite(id)).toBeUndefined()
})

it.each([0, 2026])(
  'quotes a local shuttle only with national and local technology (%i)',
  (seed) => {
    const w = coldWorld(seed),
      p = w.bases.b0,
      f = w.factions[p.ownerId]
    const cargo = { ...empty(), metal: 1 }
    f.tech.shipbuilding = 4
    f.tech.energy = 3
    const before = JSON.stringify(w)
    const quote = orbitalDelivery(w, p, 'earth', cargo)!
    expect(quote.route.arrive).toBe(w.day + 1)
    expect(quote.cost.fuel).toBeGreaterThan(0)
    expect(JSON.stringify(w)).toBe(before)
    equipColony(p, f.tech)
    expect(orbitalDelivery(w, p, 'earth', cargo)).toBeUndefined()
    p.local!.levels = { ...f.tech }
    f.tech.energy = 2
    expect(orbitalDelivery(w, p, 'earth', cargo)).toBeUndefined()
  },
)
