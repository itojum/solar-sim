import { expect, it } from 'vitest'
import { START_DAY } from './core'
import { intervene } from './commands'
import { cultureLedger } from './cultureLedger'
import { initialCulturePopulations, type CulturePopulation } from './cultures'
import { reviewParentCultures } from './parentCulture'
import type { World } from './types'

function fixture(...populations: CulturePopulation[]) {
  const bases = Object.fromEntries(
    populations.map((people, i) => {
      const id = 'b' + i
      const cultures = cultureLedger(people)
      return [
        id,
        {
          id,
          bodyId: 'earth',
          ownerId: 'f',
          population: cultures.total,
          cultures,
        },
      ]
    }),
  )
  return {
    day: START_DAY,
    scenario: 'countries',
    bases,
    factions: { f: { id: 'f', capitalId: 'b0', name: 'テスト国' } },
    ships: { s: { passengerCultures: { russian: 50000 } } },
    people: {},
    commands: [],
    chronicle: [],
  } as unknown as World
}
function start(w: World) {
  intervene(w, { kind: 'startCommonEducation', target: 'f' })
}
function years(w: World, n: number) {
  for (let i = 0; i < n; i++) {
    w.day += 360
    reviewParentCultures(w)
  }
}

it('国内で20年共存すると共通親へ転向し、乗客と同年の再実行を除外する', () => {
  const w = fixture({ german: 5000, french: 5000 })
  start(w)
  years(w, 19)
  expect(w.bases.b0.cultures!.people).toEqual({ german: 5000, french: 5000 })
  const loaded = JSON.parse(JSON.stringify(w)) as World
  years(w, 1)
  years(loaded, 1)
  reviewParentCultures(loaded)
  expect(loaded).toEqual(w)
  expect(w.bases.b0.cultures!.people).toEqual({
    german: 4950,
    french: 4950,
    european: 100,
  })
  expect(w.ships.s.passengerCultures).toEqual({ russian: 50000 })
  years(w, 120)
  expect(w.bases.b0.cultures!.people.german).toBeLessThan(1500)
  expect(
    Object.values(w.bases.b0.cultures!.people).reduce((a, b) => a + b, 0),
  ).toBe(10000)
  expect(w.chronicle.filter((e) => e.kind === 'development')).toHaveLength(1)
})

it('複数都市の国別端数を保存し、拠点間の人口は移動させない', () => {
  const w = fixture({ german: 23 }, { german: 27 }, { french: 50 })
  start(w)
  years(w, 20)
  expect(w.commonEducation!.f.candidate!.carry).toEqual({
    german: 50,
    french: 50,
  })
  const loaded = JSON.parse(JSON.stringify(w)) as World
  years(loaded, 1)
  expect(loaded.bases.b0.cultures!.people).toEqual({ german: 23 })
  expect(loaded.bases.b1.cultures!.people).toEqual({ german: 26, european: 1 })
  expect(loaded.bases.b2.cultures!.people).toEqual({ french: 49, european: 1 })
})

it('共通教育の停止や候補変更で連続年数をリセットする', () => {
  const w = fixture({ german: 4500, french: 4000, british: 1500 })
  years(w, 20)
  expect(w.commonEducation).toBeUndefined()
  start(w)
  years(w, 19)
  expect(w.commonEducation!.f.candidate!.sources).toEqual(['french', 'german'])
  w.bases.b0.cultures = cultureLedger({ italian: 5000, french: 5000 })
  years(w, 1)
  expect(w.commonEducation!.f.candidate!.years).toBe(1)
  intervene(w, { kind: 'stopCommonEducation', target: 'f' })
  expect(w.commonEducation!.f).toBeUndefined()
  start(w)
  years(w, 19)
  expect(w.bases.b0.cultures!.people).toEqual({ italian: 5000, french: 5000 })
})

it('親自身も居住する場合、その住民には転向を適用しない', () => {
  const w = fixture({ british: 1000, american: 1000 })
  start(w)
  years(w, 20)
  expect(w.bases.b0.cultures!.people).toEqual({ british: 1010, american: 990 })
})

it('共通ルートだけの組、祖先への距離超過、支持不足では成立しない', () => {
  for (const people of [
    { german: 50, han: 50 },
    { german: 50, russian: 50 },
    { german: 50, american: 50 },
    { german: 28, french: 28, british: 11, italian: 11, spanish: 11, han: 11 },
    { german: 75, french: 25 },
  ] as CulturePopulation[]) {
    const w = fixture(people)
    start(w)
    years(w, 20)
    expect(w.commonEducation!.f.candidate).toBeUndefined()
  }
})

it('旧シナリオでは共通教育の介入も年次処理も無効', () => {
  const w = fixture({ german: 50, french: 50 })
  delete w.scenario
  start(w)
  years(w, 20)
  expect(w.commonEducation).toBeUndefined()
  expect(w.commands).toEqual([])
})

it('サウジアラビアの開始時構成を固定するとアラブ文化への移行が始まる', () => {
  const w = fixture(...initialCulturePopulations('sa', [5500, 4500]))
  start(w)
  years(w, 20)
  const candidate = w.commonEducation!.f.candidate!
  expect(candidate.parent).toBe('arab')
  expect(candidate.sources).toEqual(['hejazi', 'najdi'])
  const [a, b] = Object.values(w.bases).map((b) => b.cultures!.people)
  expect(a.arab + b.arab).toBe(1080)
  expect(a.hindi + b.hindi).toBe(1000)
})
