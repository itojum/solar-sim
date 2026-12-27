import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createWorld } from '../sim'
import type { HistoryEvent } from '../sim/types'
import { cityIndex } from '../worker/cityHistory'
import { CityHistory, Chronicle } from './Chronicle'

function fixture() {
  const w = createWorld(2026)
  w.chronicle = []
  const [origin, destination] = Object.values(w.bases)
  origin.name = '新名'
  destination.name = '旧名'
  function record(
    kind: HistoryEvent['kind'],
    text: string,
    actors = [origin.id],
  ) {
    const row = {
      kind,
      text,
      actors,
      day: w.day + w.chronicle.length,
      byPlayer: false,
    }
    w.chronicle.push(row)
    return row
  }
  return { w, origin, destination, record }
}

it('links renamed bases by actor ID, keeps unverified matches separate and rejects namesake ships', () => {
  const { w, origin, destination, record } = fixture()
  const start = record('colony', '旧名を建設')
  record('crisis', '新名は放棄された', ['s9999'])
  record('crisis', '新名は放棄された', [destination.id])
  const uncertain = record('crisis', '新名は放棄された', [])
  const before = JSON.stringify(w)
  const report = cityIndex(w)(origin.id)
  expect(report.periods).toHaveLength(1)
  expect(report.periods[0].rows).toHaveLength(1)
  expect(report.periods[0].rows[0].event).toBe(start)
  expect(report.uncertain.map((r) => r.event)).toEqual([uncertain])
  expect(report.periods[0].end).toBeUndefined()
  expect(JSON.stringify(w) === before).toBe(true)
})

it('counts evacuation manifests once even with two journal entries, ignores legacy boardings and distinguishes unknown from zero', () => {
  const { w, origin, destination, record } = fixture()
  record('migration', '新名から旧名へ42人が避難船に乗船', [
    origin.id,
    destination.id,
    's2',
  ])
  record('migration', '新名から旧名に42人が避難', [destination.id, origin.id])
  delete w.movementHistory
  expect(cityIndex(w)(origin.id).evacuated).toBeUndefined()
  const key = [
    origin.id,
    'f0',
    destination.id,
    'f1',
    'earth',
    '避難',
    '到着',
    destination.id,
    'f1',
  ].join('|')
  w.movementHistory = {
    since: w.day,
    aboard: {},
    years: { 2027: { ['2026|' + key]: [42, 1], ['0|' + key]: [11, 1] } },
  }
  const find = cityIndex(w)
  expect(find(origin.id).evacuated).toBe(42)
  expect(find(destination.id).evacuated).toBe(0)
  expect(find(origin.id).periods[0].rows.map((r) => r.subject)).toEqual([
    '避難出発',
    '避難到着',
  ])
})

it('splits abandoned sites at settlement dates and preserves the order of conflict and autonomy reports', () => {
  const { w, origin, record } = fixture()
  for (let i = 0; i < 12; i++) {
    record('colony', i ? '旧名に再入植' : '旧名を建設')
    record('crisis', '旧名で生命維持が困難となり、避難を要請')
    if (i < 11) record('crisis', '旧名は全住民の退避により放棄された')
  }
  record('blockade', '旧名を封鎖')
  record('capture', '旧名を占領')
  record('development', '旧名で自治交渉の機運')
  record('independence', '旧名が独立')
  const report = cityIndex(w)(origin.id)
  expect(report.openings).toBe(12)
  expect(report.periods.filter((p) => p.end !== undefined)).toHaveLength(11)
  expect(report.periods.at(-1)?.rows.map((r) => r.subject)).toEqual([
    '再入植',
    '避難要請',
    '封鎖',
    '占領',
    '自治',
    '独立',
  ])
  const noop = () => {}
  const initial = renderToStaticMarkup(
    <Chronicle w={w} actor={origin.id} jump={noop} />,
  )
  expect(initial).toContain('都市史を試す')
  expect(initial).not.toContain('都市史を検索')
  const view = renderToStaticMarkup(
    <CityHistory w={w} id={origin.id} select={noop} jump={noop} />,
  )
  for (const label of [
    '建設・再入植 12回',
    '放棄 11回',
    '年表に戻る',
    '都市史を検索',
    '旧名を建設',
    '都市史の次のページ',
  ])
    expect(view).toContain(label)
})
