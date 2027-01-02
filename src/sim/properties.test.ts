import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { createWorld, intervene, resources, step, techs } from './index'
import { roles } from './core'
import { found } from './economy'
import type { Command, World } from './types'

// 200年を計算しなくても届くよう、開拓の進んだ状態を直接作る。その上で介入を
// 任意の順に重ね、どの歴史でも成り立つ条件だけを確かめる。長期の変化そのもの
// （独立、戦争、人口の推移など）は `npm run simulate` で確かめる。
const pick = fc.nat({ max: 999 })
const site = fc.record({
  owner: pick,
  body: fc.constantFrom('moon', 'mars', 'mercury', 'ganymede', 'titan'),
  kind: fc.constantFrom('colony' as const, 'station' as const),
  population: fc.integer({ min: 200, max: 200_000 }),
})
const action = fc.record({
  kind: fc.constantFrom<Command['kind']>(
    'discovery',
    'accident',
    'plague',
    'migration',
    'insight',
    'suspendResearch',
    'restoreResearch',
    'coup',
    'vassalize',
    'liberate',
    'merge',
    'friendship',
    'hostility',
    'flare',
    'asteroid',
    'birth',
    'death',
  ),
  target: pick,
  other: pick,
  detail: pick,
  days: fc.integer({ min: 0, max: 45 }),
})
// 世界の生成は進行より重い。通常は6つのシードを使い回し、範囲を広げるときは
// 任意のシードから作る。
const wide = import.meta.env.VITE_PROPERTY_RUNS !== undefined
const scenario = fc.record({
  seed: wide
    ? fc.nat({ max: 100_000 })
    : fc.constantFrom(0, 1, 42, 77, 2026, 9),
  tech: fc.integer({ min: 1, max: 5 }),
  sites: fc.array(site, { maxLength: 5 }),
  actions: fc.array(action, { minLength: 1, maxLength: 8 }),
})
type Scenario = typeof scenario extends fc.Arbitrary<infer T> ? T : never
type Action = Scenario['actions'][number]

const at = <T>(list: readonly T[], n: number) => list[n % list.length]

function open({ seed, tech, sites }: Scenario) {
  const w = createWorld(seed)
  const factions = Object.values(w.factions)
  for (const f of factions) for (const t of techs) f.tech[t] = tech
  sites.forEach((s, i) =>
    found(w, at(factions, s.owner), s.kind, s.body, '試験' + i, s.population),
  )
  return w
}
function act(w: World, a: Action) {
  const national = [
    'insight',
    'suspendResearch',
    'restoreResearch',
    'coup',
    'vassalize',
    'liberate',
    'merge',
    'friendship',
    'hostility',
    'birth',
  ].includes(a.kind)
  const ids = Object.keys(
    national ? w.factions : a.kind === 'death' ? w.people : w.bases,
  )
  intervene(w, {
    kind: a.kind,
    target:
      a.kind === 'flare' || a.kind === 'asteroid'
        ? undefined
        : at(ids, a.target),
    other: at(Object.keys(w.factions), a.other),
    tech: at(techs, a.detail),
    resource: at(resources, a.detail),
    role: at(roles, a.detail),
  })
  for (let day = 0; day < a.days; day++) step(w)
}

// 正常な世界では場所を使わないので、見つかったときだけ組み立てる。
function invalidNumber(value: unknown): string | undefined {
  if (typeof value === 'number')
    return Number.isFinite(value) ? undefined : ' = ' + value
  if (!value || typeof value !== 'object') return
  for (const key of Object.keys(value)) {
    const found = invalidNumber((value as Record<string, unknown>)[key])
    if (found) return '.' + key + found
  }
}
function check(w: World) {
  expect(invalidNumber(w)).toBeUndefined()
  for (const b of Object.values(w.bases)) {
    expect(b.population, b.id + ' 人口').toBeGreaterThanOrEqual(0)
    if (b.unmanned || b.status === 'abandoned')
      expect(b.population, b.id + ' 無人').toBe(0)
    expect(b.damage, b.id + ' 損傷').toBeGreaterThanOrEqual(0)
    expect(b.damage, b.id + ' 損傷').toBeLessThanOrEqual(1)
    for (const r of resources)
      expect(b.stock[r], b.id + ' ' + r).toBeGreaterThanOrEqual(0)
    b.plant?.stock.forEach((n, i) =>
      expect(n, b.id + ' 品目' + i).toBeGreaterThanOrEqual(0),
    )
    const l = b.labor
    if (l) {
      expect(l.employed, b.id + ' 雇用').toBeLessThanOrEqual(l.force)
      expect(l.unemployed, b.id + ' 失業').toBeGreaterThanOrEqual(0)
    }
    expect(w.factions[b.ownerId].mergedInto, b.id + ' 所有国').toBeUndefined()
  }
  for (const f of Object.values(w.factions)) {
    const book = f.budget
    if (!book?.finance || f.mergedInto) continue
    const owned = book.finance.principal.reduce((s, v) => s + v, 0)
    expect(Math.abs(owned - book.debt), f.id + ' 債務').toBeLessThan(
      1e-8 * Math.max(1, book.debt),
    )
  }
}

// シードを固定し、毎回同じ組み合わせを検査する。範囲を広げるときは
// `VITE_PROPERTY_RUNS=500 VITE_PROPERTY_SEED=7` のように指定する。
const options = (runs: number) => ({
  numRuns: Number(import.meta.env.VITE_PROPERTY_RUNS ?? runs),
  seed: Number(import.meta.env.VITE_PROPERTY_SEED ?? 2026),
})
const limit = 1_800_000
it(
  'keeps population, stocks, labour and debt valid under any interventions',
  async () => {
    await fc.assert(
      fc.property(scenario, (s) => {
        const w = open(s)
        for (const a of s.actions) {
          act(w, a)
          check(w)
        }
      }),
      options(40),
    )
  },
  limit,
)
it(
  'continues identically after a save at any point',
  async () => {
    await fc.assert(
      fc.property(scenario, pick, (s, cut) => {
        const w = open(s)
        const split = cut % s.actions.length
        for (const a of s.actions.slice(0, split)) act(w, a)
        const saved: World = JSON.parse(JSON.stringify(w))
        for (const a of s.actions.slice(split)) {
          act(w, a)
          act(saved, a)
        }
        expect(JSON.parse(JSON.stringify(saved))).toEqual(
          JSON.parse(JSON.stringify(w)),
        )
      }),
      options(20),
    )
  },
  limit,
)

it(
  'checks the Wasm closing after randomized interventions',
  () => {
    const zig = testEngine()
    // Start from the shared TS fixture; always cross at least one closing.
    fc.assert(
      fc.property(scenario, (s) => {
        const w = open(s)
        const before = zig.production.runs
        setEngine(zig)
        try {
          for (const a of s.actions) act(w, a)
          for (let day = 0; day < 30; day++) step(w)
          expect(zig.production.runs).toBeGreaterThan(before)
          check(w)
        } finally {
          setEngine(undefined)
        }
      }),
      options(6),
    )
  },
  limit,
)
