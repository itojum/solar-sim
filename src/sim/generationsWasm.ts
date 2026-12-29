import { regionOf } from '../data/regions'
import names from '../data/civilizations.json'
import { baseIndex } from './baseIndex'
import { record, retire, roles, YEAR } from './core'
import type { World } from './types'
import type { liveWorld } from '../wasm/live'

export function closeGenerations(live: ReturnType<typeof liveWorld>, w: World) {
  const active = w.activePeople
  const input = [w.rngState, active.length, w.day, YEAR, roles.length]
  for (const id of active) {
    const p = w.people[id]
    input.push(p.born, p.lifespan)
  }
  const countries = Object.values(w.factions).filter((f) => !f.mergedInto)
  const sites = baseIndex(w).byOwner
  for (const f of countries) {
    const region = regionOf(f)
    input.push(
      Number(!!sites.get(f.id)?.some((b) => b.population >= 1)),
      region?.people.length ?? 0,
      0,
      0,
      names.given.length,
      names.family.length,
      0,
      0,
    )
    if (region)
      for (const [given, family] of region.people)
        input.push(given.length, family.length)
  }
  const out = live.ledger(98, input.length, (data) => data.set(input))
  w.rngState = out[0]
  let k = 5 + active.length * 2
  for (let i = active.length - 1; i >= 0; i--) {
    if (!out[5 + 2 * i]) continue
    const p = w.people[active[i]],
      f = w.factions[p.factionId]
    retire(w, p.id)
    record(
      w,
      'person',
      f.name + 'の' + p.role + '、' + p.name + 'が死去',
      [f.id, p.id],
      w.bases[f.capitalId].bodyId,
    )
  }
  for (const f of countries) {
    const j = k
    k += 8 + 2 * out[j + 1]
    if (out[j + 2] < 0) continue
    const region = regionOf(f)
    const [given, family] = region
      ? region.people[out[j + 3]]
      : [names.given, names.family]
    const first = given[out[j + 4]],
      last = family[out[j + 5]]
    const id = 'p' + w.serial++,
      role = roles[out[j + 2]]
    const name = region?.familyFirst ? last + first : first + '・' + last
    w.people[id] = {
      id,
      name,
      role,
      factionId: f.id,
      born: out[j + 6],
      lifespan: out[j + 7],
    }
    active.push(id)
    f.bonuses[role] = (f.bonuses[role] || 0) + 1
    record(
      w,
      'person',
      f.name + 'で' + role + 'の' + name + 'が台頭',
      [f.id, id],
      w.bases[f.capitalId].bodyId,
    )
  }
}
