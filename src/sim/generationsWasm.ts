import { regionOf } from '../data/regions'
import names from '../data/civilizations.json'
import { baseIndex } from './baseIndex'
import { record, roles, YEAR } from './core'
import type { World } from './types'
import type { liveWorld } from '../wasm/live'

// The roster can refer to a merged faction, and old saves can contain a role
// outside the current list. Keep those bonus slots separate from new choices.
export function closeGenerations(live: ReturnType<typeof liveWorld>, w: World) {
  const active = w.activePeople
  const countries = Object.values(w.factions)
  const indices = new Map(countries.map((f, i) => [f.id, i]))
  const keys = [...roles]
  const people: number[] = []
  for (const id of active) {
    const p = w.people[id]
    let role = keys.indexOf(p.role)
    if (role < 0) role = keys.push(p.role) - 1
    people.push(indices.get(p.factionId)!, role, p.born, p.lifespan)
  }
  const sites = baseIndex(w).byOwner
  const geography: number[] = [],
    states: number[] = [],
    bonuses: number[] = []
  let sampler = 5 + 2 * active.length
  for (const f of countries) {
    const homes = sites.get(f.id) ?? [],
      tables = regionOf(f)?.people ?? []
    states.push(+!!f.mergedInto, homes.length, tables.length, 0, 0)
    for (const role of keys) bonuses.push(f.bonuses[role] ?? NaN)
    for (const b of homes) geography.push(b.population)
    for (const [given, family] of tables)
      geography.push(given.length, family.length)
    sampler += 8 + 2 * tables.length
  }
  // Output sections follow the inputs: death events, surviving indices,
  // appointments and the sampler's name and lifetime choices.
  const start = 14 + people.length
  const deaths = start + states.length + bonuses.length + geography.length
  const survivors = deaths + 2 * active.length
  const births = survivors + active.length
  const scratch = births + 2 * countries.length
  const out = live.ledger(98, scratch + sampler, (data) => {
    data.set([
      w.rngState,
      w.day,
      YEAR,
      w.serial,
      active.length,
      countries.length,
      roles.length,
      keys.length,
      names.given.length,
      names.family.length,
      0,
      0,
      0,
      geography.length,
    ])
    data.set(people, 14)
    data.set(states, start)
    data.set(bonuses, start + states.length)
    data.set(geography, start + states.length + bonuses.length)
  })
  w.rngState = out[0]
  w.serial = out[3]
  for (let i = 0; i < out[10]; i++) {
    const at = deaths + 2 * i
    const p = w.people[active[out[at]]],
      f = w.factions[p.factionId]
    p.died = out[1]
    f.bonuses[p.role] = out[at + 1]
    record(
      w,
      'person',
      f.name + 'の' + p.role + '、' + p.name + 'が死去',
      [f.id, p.id],
      w.bases[f.capitalId].bodyId,
    )
  }
  // Zig emits stable, ascending indices, so this copy cannot overwrite a
  // later source. Preserve the array object retained by the UI.
  for (let i = 0; i < out[12]; i++) active[i] = active[out[survivors + i]]
  active.length = out[12]
  for (let i = 0; i < out[11]; i++) {
    const at = births + 2 * i,
      index = out[at],
      f = countries[index]
    const state = start + 5 * index,
      j = scratch + out[state + 3]
    const region = regionOf(f)
    const [given, family] = region
      ? region.people[out[j + 3]]
      : [names.given, names.family]
    const first = given[out[j + 4]],
      last = family[out[j + 5]]
    const id = 'p' + out[state + 4],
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
    f.bonuses[role] = out[at + 1]
    record(
      w,
      'person',
      f.name + 'で' + role + 'の' + name + 'が台頭',
      [f.id, id],
      w.bases[f.capitalId].bodyId,
    )
  }
}
