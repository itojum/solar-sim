import { axisKeys } from '../data/values'
import type { Tech, Values } from './types'
import {
  research,
  completed,
  requirements,
  researchCapacity,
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
  const remaining = totalStudies - techs.reduce((n, t) => n + k.count[t] - 1, 0)
  for (let i = 0; i < remaining; i++) {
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
  b.infrastructure!.coverage = b.housing!.condition = 1
  b.capacity = b.population + 12
  b.visitors = 5
  intervene(w, { kind: 'migration', target: b.id })
  expect(b.population).toBe(b.capacity - 5)
  const before = f.research
  const project = f.project!
  const node = nextNode(f, project)!
  const counts = { ...f.knowledge!.count }
  b.stock.energy = 0
  research(w, f, [b])
  expect(f.knowledge!.rate).toBe(0)
  expect(f.knowledge!.count).toEqual(counts)
  // A blackout may switch to energy research, saving the original work.
  if (f.project !== project) {
    expect(f.knowledge!.partial[node.id]).toBe(before)
    expect(f.research).toBe(0)
  } else expect(f.research).toBe(before)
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
  expect(nodes).toHaveLength(325)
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
it.for([false, true])(
  'speeds up only the subject under study, and only with a partner who knows it (Zig %s)',
  async (zig, { onTestFinished }) => {
    const w = createWorld(2026),
      f = w.factions.f0,
      g = w.factions.f1,
      b = w.bases.b0
    if (zig) {
      const { testEngine } = await import('../test/wasm')
      const { setEngine } = await import('../wasm/engine')
      const e = testEngine()
      setEngine(e)
      onTestFinished(() => {
        setEngine(undefined)
        expect(e.world!.counts[30]).toBeGreaterThan(0)
      })
    }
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
  },
)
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
  expect(k.count.life).toBe(11)
  expect(k.count.energy).toBe(29)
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

it('parallelizes advanced experiments only with researchers, faculty and actual funding', () => {
  const w = createWorld(2026)
  const f = w.factions.f0
  const b = w.bases[f.capitalId]
  const a = b.academy!
  const k = f.knowledge!
  f.project = 'life'
  f.bonuses = {}
  if (b.institutions) b.institutions.ai = 0
  a.force = 500_000_000
  a.uptime = 1
  a.education = 1
  const measure = (
    tier: number,
    labs: number,
    faculty: number,
    funding: number,
  ) => {
    k.count.life = completed(tier - 1)
    const req = requirements(tier)
    a.power = a.force * req.labs * labs
    a.faculty = a.force * req.faculty * faculty
    a.spent = a.force * req.spending * funding
    const { potential } = researchCapacity(f, [b])
    return { rate: k.rate, capacity: k.capacity, potential }
  }
  const single = measure(5, 2, 1, 1)
  expect(single.rate).toBeCloseTo(Math.log10(1 + a.power) / 6)
  expect(measure(5, 2, 2, 1)).toEqual(single)
  expect(measure(5, 2, 1, 2)).toEqual(single)
  expect(measure(5, 2, 2, 0.25).rate).toBeCloseTo(single.rate / 2)
  const paired = measure(5, 2, 2, 2)
  expect(paired.rate).toBeCloseTo(single.rate * Math.SQRT2)
  expect(paired.rate).toBeLessThan(paired.capacity)
  expect(measure(5, 2, 3, 3)).toEqual(paired)
  expect(measure(4, 2, 2, 2).capacity).toBeCloseTo(
    (single.capacity * (1 + Math.SQRT2)) / 2,
  )
  expect(measure(3, 2, 2, 2).capacity).toEqual(single.capacity)
  a.education = 0.4
  const capped = measure(5, 2, 2, 2)
  expect(capped.rate).toEqual(capped.capacity)
  expect(capped.potential).toBeGreaterThan(capped.rate)
  expect(measure(5, 3, 3, 3).rate).toEqual(capped.rate)
  b.stock.energy = 0
  expect(measure(5, 2, 2, 2).rate).toBe(0)
})

it('keeps finished designs and defers design progress once when loading the 280-node tree', () => {
  const w = createWorld(2026)
  delete w.researchSteps
  for (const f of Object.values(w.factions)) {
    const k = f.knowledge!
    for (const t of techs) k.count[t] = 1 + 6 * (k.levels[t] - 1)
  }
  const f = w.factions.f0,
    k = f.knowledge!
  f.project = 'life'
  f.research = 0.625
  k.count.life = 6
  k.count.automation = 55
  k.levels.automation = f.tech.automation = 10
  upgradeResearchSave(w, 3)
  expect(k.count.automation).toBe(completed(10))
  expect(nextNode(f, 'life')?.id).toBe('life-2-6')
  expect(f.research).toBe(0)
  expect(k.partial['life-2-3']).toBe(0.625)
  const copy = structuredClone(k)
  upgradeResearchSave(w, 3)
  expect(k).toEqual(copy)
})
