import { expect, it } from 'vitest'
import { invalidateBases } from './baseIndex'
import { START_DAY } from './core'
import { rankHosts, remoteSettlements } from './migrationCandidates'
import type { Base, World } from './types'

function fixture(n: number) {
  const w = { bases: {}, day: START_DAY } as World
  function add(bodyId: string, kind: Base['kind'] = 'city', unmanned = false) {
    const id = 'b' + Object.keys(w.bases).length
    return w.bases[id] = { id, ownerId: 'f1', kind, bodyId, unmanned } as Base
  }
  add('earth')
  const remote = Array.from({ length: n }, (_, i) => {
    add('earth')
    return add(i % 2 ? 'moon' : 'mars')
  })
  add('moon', 'station')
  add('mars', 'colony', true)
  return { w, add, remote }
}

it('skips the entire home body while preserving small market order, including after founding', () => {
  const { w, add, remote } = fixture(15)
  expect(remoteSettlements(w, 'earth', 'f1')).toEqual(remote)
  const next = add('venus')
  invalidateBases(w)
  expect(remoteSettlements(w, 'earth', 'f1')).toEqual([...remote, next])
})

it('bounds the survey independently of settlement count and rotates through every remote town', () => {
  const { w, remote } = fixture(257)
  const seen = new Set<Base>()
  for (let i = 0; i < remote.length; i++, w.day += 30) {
    const surveyed = remoteSettlements(w, 'earth', 'f3')
    expect(new Set(surveyed).size).toBe(32)
    for (const b of surveyed) seen.add(b)
  }
  expect(seen).toEqual(new Set(remote))
  expect(remoteSettlements(structuredClone(w), 'earth', 'f3'))
    .toEqual(remoteSettlements(w, 'earth', 'f3'))
})

it('keeps high capacity hosts, rotates others and uses the same remaining beds across ports', () => {
  const hosts = fixture(32).remote.map((b, i) =>
    ({ b, free: 100 + i, intake: 200, access: 1, appeal: 0 }))
  expect(rankHosts(hosts.slice(0, 16))).toBeUndefined()
  const pick = rankHosts(hosts)!
  const seen = new Set()
  for (let month = 0; month < 24; month++) {
    const selected = pick(START_DAY + month * 30, 'b1')
    expect(selected).toHaveLength(16)
    expect(selected.slice(-8)).toEqual(hosts.slice(-8))
    for (const h of selected) seen.add(h)
  }
  expect(seen.size).toBe(32)
  pick(START_DAY, 'b1').at(-1)!.free -= 100
  expect(pick(START_DAY, 'b2').at(-1)!.free).toBe(31)
})
