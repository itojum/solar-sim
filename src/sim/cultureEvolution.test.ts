import { expect, it } from 'vitest'
import { START_DAY } from './core'
import { intervene } from './commands'
import { cultureLedger } from './cultureLedger'
import { evolveCultures } from './cultureEvolution'
import type { World } from './types'

function world(
  people: Record<string, number> = { german: 5000, french: 5000 },
) {
  const cultures = cultureLedger(people)
  return {
    scenario: 'countries',
    day: START_DAY,
    commands: [],
    chronicle: [],
    people: {},
    factions: {
      f: { id: 'f', name: '独立国', capitalId: 'b', founded: START_DAY },
    },
    bases: {
      b: {
        id: 'b',
        ownerId: 'f',
        kind: 'colony',
        name: '丘陵',
        bodyId: 'mars',
        status: 'stable',
        identity: 72,
        stability: 80,
        institutions: { autonomy: true },
        cultures,
        population: cultures.total,
        serviceMarket: { '教育・職業訓練': { need: 100, served: 70 } },
      },
    },
  } as unknown as World
}

function advance(w: World, years: number) {
  for (let i = 0; i < years; i++) {
    w.day += 360
    evolveCultures(w)
  }
}

it('教育の実績と文化構成に応じて導入し、拒否と再開の介入を保存する', () => {
  const w = world()
  const training = w.bases.b.serviceMarket!['教育・職業訓練']
  training.served = 69
  advance(w, 1)
  expect(w.commonEducation).toBeUndefined()
  training.served = 70
  advance(w, 1)
  expect(w.commonEducation!.f.automatic).toBe(true)
  intervene(w, { kind: 'stopCommonEducation', target: 'f' })
  const loaded = JSON.parse(JSON.stringify(w)) as World
  advance(loaded, 2)
  expect(loaded.commonEducation!.f).toBeUndefined()
  intervene(loaded, { kind: 'allowCommonEducation', target: 'f' })
  advance(loaded, 1)
  expect(loaded.commonEducation!.f.automatic).toBe(true)
})
it('融合を親への移行より優先し、同年の二重転向と保存復帰による分岐を防ぐ', () => {
  const w = world()
  advance(w, 29)
  expect(w.culturalEvolution!.nodes).toHaveLength(0)
  const loaded = JSON.parse(JSON.stringify(w)) as World
  const people = w.bases.b.cultures!.people
  const prior = { ...people }
  advance(w, 1)
  advance(loaded, 1)
  evolveCultures(loaded)
  expect(w).toEqual(loaded)
  expect(w.culturalEvolution!.nodes[0]).toMatchObject({
    parent: 'european',
    reason: 'fusion',
    distance: 6,
  })
  expect(people.european).toBe(prior.european)
  expect(people['local-0']).toBe(2 * Math.floor(prior.german / 100))
  advance(w, 60)
  expect(w.culturalEvolution!.nodes).toHaveLength(1)
  expect(Object.values(people).reduce((sum, n) => sum + n, 0)).toBe(10000)
})
it('異系統の融合には天体の親を一度だけ作る', () => {
  const w = world({ german: 500, han: 500 })
  w.bases.c = structuredClone(w.bases.b)
  w.bases.c.id = 'c'
  advance(w, 30)
  expect(w.culturalEvolution!.nodes.map((n) => n.parent)).toEqual([
    'root',
    'region-mars',
    'region-mars',
  ])
  expect(w.bases.b.cultures!.people['local-1']).toBe(10)
  expect(w.bases.c.cultures!.people['local-2']).toBe(10)
})
it('独立後50年または独自性80を30年維持した植民地で分岐する', () => {
  const w = world({ american: 1000 })
  w.factions.f.parentId = 'old'
  w.bases.b.identity = 0
  advance(w, 49)
  expect(w.culturalEvolution!.nodes).toHaveLength(0)
  advance(w, 1)
  expect(w.culturalEvolution!.nodes[0]).toMatchObject({
    parent: 'american',
    reason: 'branch',
    distance: 5,
  })
  expect(w.bases.b.cultures!.people).toEqual({ american: 990, 'local-0': 10 })
  const colony = world({ american: 1000 })
  colony.bases.b.identity = 80
  advance(colony, 29)
  colony.bases.b.identity = 79
  advance(colony, 1)
  colony.bases.b.identity = 80
  advance(colony, 29)
  expect(colony.culturalEvolution!.nodes).toHaveLength(0)
  advance(colony, 1)
  expect(colony.culturalEvolution!.nodes).toHaveLength(1)
})
it('旧世界や祖先と子孫だけの混在から融合を生まない', () => {
  const legacy = world()
  delete legacy.scenario
  advance(legacy, 30)
  expect(legacy.culturalEvolution).toBeUndefined()
  const w = world({ british: 5000, american: 5000 })
  advance(w, 30)
  expect(w.culturalEvolution!.nodes).toHaveLength(0)
})
