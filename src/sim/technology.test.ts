import {
  research,
  missing,
  initKnowledge,
  insight,
  nextNode,
  selectProject,
} from './technology'
import { nodes } from '../data/technology'
import { upgradeResearchSave } from './researchSave'
import { relationKey } from './core'
import { it, expect } from 'vitest'
import { createWorld, techs, intervene } from './index'
import { migrateSettlements } from './migrate'

it('can research all ten branches without skipping supporting technologies', () => {
  const w = createWorld(21),
    f = w.factions.f0,
    home = w.bases[f.capitalId]
  const k = f.knowledge!
  for (let i = 0; i < 240; i++) {
    f.research = 1
    const old = { ...k.count }
    const t = f.project!
    expect(missing(f, t)).toEqual([])
    research(w, f, [home])
    expect(k.count[t]).toBe(old[t] + 1)
  }
  expect(techs.every((t) => k.levels[t] === 5)).toBe(true)
  for (let i = 0; i < 10; i++) research(w, f, [home])
  expect(techs.every((t) => f.tech[t] === 5)).toBe(true)
})
it('retains legacy research, caps migration at available beds and stops labs without power', () => {
  const w = createWorld(22),
    f = w.factions.f0,
    b = w.bases.b0
  f.tech.life = 4
  Reflect.deleteProperty(f.tech, 'energy')
  migrateSettlements(w)
  expect(f.tech.energy).toBe(1)
  expect(f.tech.life).toBe(4)
  b.capacity = b.population + 12
  b.visitors = 5
  intervene(w, { kind: 'migration', target: b.id })
  expect(b.population).toBe(b.capacity - 5)
  const before = f.research
  b.stock.energy = 0
  research(w, f, [b])
  expect(f.research).toBe(before)
})
it('prioritizes power shortages and keeps discoveries separate from installed equipment', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    b = w.bases.b0
  b.stock.energy = 0
  expect(selectProject(w, f, [b])).toBe('energy')
  const before = f.tech.propulsion
  insight(w, f, 'propulsion')
  expect(f.knowledge!.levels.propulsion).toBe(before + 1)
  expect(f.tech.propulsion).toBe(before)
  expect(nodes).toHaveLength(250)
})
it('preserves partial research when loading a previous generation save', () => {
  const w = createWorld(2026),
    f = w.factions.f0
  delete f.knowledge
  f.project = 'life'
  f.research = 0.625
  upgradeResearchSave(w)
  expect(nextNode(f, 'life')?.step).toBe(2)
  expect(f.research).toBeCloseTo(0.5)
  expect(w.bases.b0.equipment).toBeDefined()
})
it('limits spread to connected nations and balances paid licenses without losing knowledge on expiry', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    g = w.factions.f1,
    b = w.bases.b0
  const k = initKnowledge(f)
  insight(w, g, 'life')
  f.project = 'propulsion'
  f.research = 0
  k.count.life = 6
  const n = nextNode(f, 'life')!
  k.partial[n.id] = 0.3
  research(w, f, [b])
  expect(k.partial[n.id]).toBe(0.3)
  f.overlordId = g.id
  w.relations[relationKey(f.id, g.id)] = 55
  for (const a of [f, g])
    a.budget = { reserves: 50, trend: 1000 } as NonNullable<typeof a.budget>
  research(w, f, [b])
  expect(k.licenses.life?.source).toBe(g.id)
  expect(k.paid).toBeGreaterThan(0)
  expect(k.paid).toBe(g.knowledge?.received)
  expect(f.budget!.reserves + g.budget!.reserves).toBeCloseTo(100)
  w.day += 1080
  delete f.overlordId
  research(w, f, [b])
  expect(k.levels.life).toBe(1)
  expect(k.count.life).toBe(6)
})

it('preserves completed tiers and defers unfinished designs across the 170-node migration', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    k = f.knowledge!
  f.project = 'life'
  f.research = 0.375
  k.count.life = 8
  f.tech.life = k.levels.life = 2
  k.count.energy = 17
  f.tech.energy = k.levels.energy = 5
  upgradeResearchSave(w, 2)
  expect(k.count.life).toBe(10)
  expect(k.count.energy).toBe(25)
  expect(nextNode(f, 'life')?.id).toBe('life-3-4')
  expect(f.research).toBe(0)
  expect(k.partial['life-3-3']).toBe(0.375)
  expect(f.tech.life).toBe(2)
})
