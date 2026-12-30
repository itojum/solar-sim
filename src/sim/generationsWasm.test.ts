import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { addPerson, roll } from './core'
import { coldWorld } from './index'
import { generations } from './politics'

it('retires in reverse order, keeps merged bonuses and skips empty countries without skipping their draw', ({ onTestFinished }) => {
  const w = coldWorld(2026)
  const [empty, target, merged, ...others] = Object.values(w.factions)
  for (const f of [merged, ...others]) f.mergedInto = target.id
  for (const b of Object.values(w.bases))
    b.population = b.ownerId === empty.id ? 0.999 : 1
  for (const id of w.activePeople) w.people[id].born = w.day
  target.region = '中国'
  const first = addPerson(w, target, '提督')
  const remaining = addPerson(w, target, '発明家')
  const former = addPerson(w, merged, '旧役職')
  const last = addPerson(w, target, '提督')
  for (const p of [first, former, last]) p.born = w.day - p.lifespan
  const start = w.chronicle.length
  const id = 'p' + w.serial
  // The first two draws are both below .006. Only the second country has
  // a million residents. Its next draw selects an admiral.
  w.rngState = 10359
  const ref = structuredClone(w)
  generations(ref)
  const next = roll(ref)
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  const roster = w.activePeople
  generations(w)
  expect(w.activePeople).toBe(roster)
  expect(w.activePeople).toEqual(ref.activePeople)
  expect(w.activePeople.slice(-2)).toEqual([remaining.id, id])
  expect(w.people[id]).toMatchObject({ factionId: target.id, role: '提督' })
  expect(w.chronicle.slice(start).map((e) => e.actors[1])).toEqual([
    last.id, former.id, first.id, id,
  ])
  expect(w.people).toEqual(ref.people)
  expect(w.serial).toBe(ref.serial)
  expect(merged.bonuses.旧役職).toBe(0)
  for (const f of Object.values(w.factions))
    expect(f.bonuses).toEqual(ref.factions[f.id].bonuses)
  expect(w.chronicle).toEqual(ref.chronicle)
  expect(roll(w)).toBe(next)
  expect(engine.world!.counts[98]).toBe(1)
})
