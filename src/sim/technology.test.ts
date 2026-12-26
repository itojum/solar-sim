import { axisKeys } from '../data/values'
import type { Tech, Values } from './types'
import {
  research,
  missing,
  initKnowledge,
  insight,
  nextNode,
  selectProject,
  researchTaste,
  studyCost,
} from './technology'
import { nodes, eraOf, maxLevel, totalStudies } from '../data/technology'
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
  for (let i = 0; i < totalStudies; i++) {
    f.research = 1
    const old = { ...k.count }
    const t = f.project!
    expect(missing(f, t)).toEqual([])
    research(w, f, [home])
    expect(k.count[t]).toBe(old[t] + 1)
  }
  expect(techs.every((t) => k.levels[t] === maxLevel(t))).toBe(true)
  for (let i = 0; i < 10; i++) research(w, f, [home])
  expect(techs.every((t) => f.tech[t] === maxLevel(t))).toBe(true)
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
  expect(nodes).toHaveLength(280)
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
it('speeds up only the subject under study, and only with a partner who knows it', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    g = w.factions.f1,
    b = w.bases.b0
  const k = initKnowledge(f)
  f.project = 'life'
  f.research = 0
  insight(w, g, 'life')
  const month = () => {
    const before = f.research
    research(w, f, [b])
    return (f.research - before) * studyCost(k, nextNode(f, 'life')!)
  }
  expect(month()).toBeCloseTo(k.rate)
  expect(k.aid).toBeUndefined()
  f.overlordId = g.id
  w.relations[relationKey(f.id, g.id)] = 55
  const partial = { ...k.partial },
    count = { ...k.count },
    levels = { ...k.levels }
  expect(month()).toBeCloseTo(k.rate * (1 + k.aid!.bonus))
  expect(k.aid).toMatchObject({ source: g.id, channel: '宗属交流' })
  expect(k.aid!.bonus).toBeGreaterThan(0)
  // Help never completes a study or opens a design by itself.
  expect(k.count).toEqual(count)
  expect(k.levels).toEqual(levels)
  delete partial[nextNode(f, 'life')!.id]
  expect(k.partial).toMatchObject(partial)
  expect(Object.keys(k.partial)).toHaveLength(Object.keys(partial).length + 1)
  f.project = 'propulsion'
  research(w, f, [b])
  expect(k.aid).toBeUndefined()
  // Without laboratories there is nothing to help.
  f.project = 'life'
  research(w, f, [])
  expect(k.aid).toBeUndefined()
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
it('lets the character of a nation decide which fields it studies first', () => {
  const plain = Object.fromEntries(axisKeys.map((k) => [k, 50])) as Values
  for (const t of techs)
    expect(researchTaste(plain, t)).toEqual({ factor: 1, trait: '' })
  // Average studies known per field while a nation works undisturbed. It
  // tells which fields come first, although all are learned in the end.
  const course = (change: Partial<Values>) => {
    const w = createWorld(2026),
      f = w.factions.f0,
      home = w.bases[f.capitalId]
    Object.assign(f.values, plain, change)
    const seen = new Set<string>()
    const count = {} as Record<Tech, number>
    for (let i = 0; i < 110; i++) {
      f.research = 1
      research(w, f, [home])
      seen.add(f.knowledge!.reason!)
      for (const t of techs)
        count[t] = (count[t] ?? 0) + f.knowledge!.count[t] / 110
    }
    return { count, reasons: [...seen].join() }
  }
  const settlers = course({ expansion: 95 }),
    homebodies = course({ expansion: 5 }),
    scholars = course({ science: 95, welfare: 10 }),
    carers = course({ welfare: 95 }),
    soldiers = course({ military: 95 })
  expect(settlers.count.terraform).toBeGreaterThan(homebodies.count.terraform)
  expect(settlers.count.propulsion).toBeGreaterThan(homebodies.count.propulsion)
  expect(scholars.count.automation).toBeGreaterThan(carers.count.automation)
  expect(carers.count.medicine).toBeGreaterThan(scholars.count.medicine)
  expect(soldiers.count.weapons).toBeGreaterThan(carers.count.weapons)
  expect(settlers.reasons).toContain('拡張の国柄')
})
it('keeps every field level even for the most one-sided nations', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    home = w.bases[f.capitalId],
    k = f.knowledge!
  const generation = (t: Tech) => eraOf(t, k.levels[t])
  for (const key of axisKeys)
    for (const value of [0, 100]) {
      for (const x of axisKeys) f.values[x] = 50
      f.values[key] = value
      for (const t of techs) {
        k.count[t] = k.levels[t] = f.tech[t] = 1
        delete k.proof[t]
      }
      k.partial = {}
      delete f.project
      f.project = selectProject(w, f, [home])
      while (f.project) {
        f.research = 1
        research(w, f, [home])
        const reached = techs.map(generation)
        expect(
          Math.max(...reached) - Math.min(...reached),
          key + value,
        ).toBeLessThanOrEqual(2)
        if (Math.min(...reached) === 5) break
      }
    }
})
