import { Health } from './Health'
import { healthFlows } from '../sim/researchHistory'
import { ResearchHistory } from './ResearchHistory'
import { detailPages, statisticsPages, type Subject } from './navigation'
import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { researchSnapshot, populationFlows } from '../sim/researchHistory'
import { populationComparison } from './NationalPopulation'
import { Demography } from './Demography'
import { Services, LocalLevels } from './Services'
import { services } from '../sim/services'
import { equipColony } from '../sim/localTech'
it('displays all service sectors, ages and health series without inventing missing history', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 90; i++) step(w)
  const b = w.bases.b0
  const html = renderToStaticMarkup(
    <>
      <Demography bases={[b]} w={w} />
      <Services w={w} bases={[b]} />
    </>,
  )
  for (const name of [
    ...services,
    '年金受給目標',
    '年金支給決定額',
    '平均寿命',
    '100歳以上',
    '健康寿命',
    '年齢調整死亡率',
  ])
    expect(html).toContain(name)
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
  const research = researchSnapshot(w)
  const sample = { day: w.day, data: {}, research, closing: true }
  const national = populationFlows(research, 'nation', b.ownerId)
  for (const i of [7, 8, 9]) {
    expect(national[i]).toBeGreaterThan(0)
    expect(populationComparison([sample], i)[0].values[b.ownerId]).toBeCloseTo(
      national[i]!,
      5,
    )
  }
  for (const row of Object.values(research)) delete row[11]
  expect(populationFlows(research, 'world', '').slice(7)).toEqual([
    null,
    null,
    null,
  ])
  b.kind = 'colony'
  equipColony(b, w.factions[b.ownerId].tech)
  expect(renderToStaticMarkup(<LocalLevels b={b} w={w} />)).toContain(
    '現地の技術',
  )
})

it('separates uninsured demand from supply shortfalls in every scope', () => {
  const world = createWorld(2026)
  for (let i = 0; i < 90; i++) step(world)
  const b = world.bases.b0
  const research = researchSnapshot(world)
  const sample = { day: world.day, data: {}, research, closing: true }
  const html = renderToStaticMarkup(
    <>
      <Health w={world} bases={[b]} />
      <ResearchHistory
        save={{ world, version: 1, series: [sample] }}
        health
        scope="world"
        id=""
      />
    </>,
  )
  for (const key of [
    '医療普及率',
    '保障対象率',
    '自己負担',
    '医療保険給付',
    '費用による未受診',
    '供給不足による未受診',
    '医療効率',
    '公衆衛生',
    '平均寿命',
    'aria-label="グラフの指標"',
  ])
    expect(html).toContain(key)
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
  const rows = { b0: research.b0 }
  const m = b.serviceMarket!.医療
  for (const [scope, id, page] of [
    ['base', b.id, '拠点別統計'],
    ['body', b.bodyId, '天体統計'],
    ['nation', b.ownerId, '国別統計'],
    ['world', '', '世界統計'],
  ]) {
    expect(detailPages(page as Subject)).toContain('医療・健康')
    expect(statisticsPages(page as Subject)).toContain('医療・健康推移')
    const [access, cost, supply, insurance] = healthFlows(rows, scope, id)
    expect(access).toBeCloseTo((m.served * 100) / m.need, 4)
    expect(insurance).toBeCloseTo(b.insurance!.coverage * 100, 4)
    expect(access! + cost! + supply!).toBeCloseTo(100)
  }
  delete rows.b0[12]
  expect(healthFlows(rows, 'base', b.id)[0]).toBeNull()
})
