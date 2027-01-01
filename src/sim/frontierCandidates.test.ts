import { expect, it } from 'vitest'
import { asteroids } from '../data/asteroids'
import { bodies, empty, techs } from './core'
import { found } from './economy'
import { settlement } from './environment'
import { newRing } from './frontier'
import { coldWorld } from './index'
import { frontierCandidates, frontierClaims, launch, transfer } from './logistics'
import { layOutWorld } from './shapes'
import { withShipIds } from './shipIds'
import type { World } from './types'

function advanced() {
  const w = coldWorld(2026)
  const f = w.factions.f0
  for (const tech of techs) f.tech[tech] = 5
  f.prospects = Object.fromEntries(Object.keys(asteroids).map(id => [id, 1]))
  return w
}

function choices(w: World) {
  const f = w.factions.f0
  const home = [w.bases.b0]
  return frontierCandidates(w, f, home, home, frontierClaims(w, f)!, [0, 1, 0, 0, 0])
}

it('retains two leaders, four neighbors, four suppliers and rotates two other sites after restore', () => {
  const w = advanced()
  const f = w.factions.f0
  f.frontier = { turn: 0, promising: ['pluto', 'europa'] }
  const first = choices(w)
  expect(first.slice(0, 2)).toEqual(['pluto', 'europa'])
  expect(first.slice(2, 6)).toContain('moon')
  expect(first.slice(6, 10)).toContain('psyche')
  const covered = new Set<string>()
  for (let i = 0; i < Object.keys(bodies).length; i++) {
    f.frontier.turn = i
    const options = choices(w)
    expect(options).toHaveLength(12)
    expect(new Set(options).size).toBe(12)
    for (const id of options) covered.add(id)
  }
  const eligible = Object.keys(bodies).filter(id =>
    bodies[id].slots && settlement(id, f) !== 'blocked' && id !== 'earth')
  expect(covered).toEqual(new Set(eligible))
  const restored: World = JSON.parse(JSON.stringify(w))
  layOutWorld(restored)
  expect(choices(restored)).toEqual(choices(w))
  f.prospects!.psyche = 0.39
  expect(choices(w)).not.toContain('psyche')
  f.tech.mining = 1
  expect(choices(w)).not.toContain('europa')
})

it('shares slot counts, overlays new reservations immediately and releases cancelled ones', () => {
  const w = advanced(), f = w.factions.f0, rival = w.factions.f1
  const home = w.bases[rival.capitalId]
  const id = 'psyche'
  expect(bodies[id].slots).toBe(1)
  expect(choices(w)).toContain(id)
  withShipIds(w, () => {
    const route = { ...transfer(w, 'earth', 'moon', rival)!, to: id }
    const ship = launch(w, 'colony', rival, home, route, undefined, empty())
    expect(frontierClaims(w, rival)).toBeUndefined()
    expect(frontierClaims(w, f)![id]).toBe(1)
    expect(choices(w)).not.toContain(id)
    ship.targetId = 'recovery'
    expect(choices(w)).toContain(id)
    delete ship.targetId
    ship.ring = newRing(500, home.id, 4)
    expect(choices(w)).toContain(id)
    delete ship.ring
    delete w.ships[ship.id]
    expect(choices(w)).toContain(id)
  }, 1)
  found(w, rival, 'colony', id, '鉱山', 0)
  expect(frontierClaims(w, f)![id]).toBe(1)
  expect(choices(w)).not.toContain(id)
})
