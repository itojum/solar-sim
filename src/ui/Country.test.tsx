import { definitions, termFor, traitTerm } from './glossary'
import { axes } from '../data/values'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { relationKey } from '../sim/core'
import { Country } from './Country'
import { Finance, tradingPartners } from './Finance'
import { fiscalSnapshot } from '../sim/budget'
import type { Save } from '../worker/types'

function profile() {
  const world = createWorld(2026)
  const save: Save = { version: 4, world, series: [] }
  const id = 'f1'
  return { save, id, goNation: () => {}, goBody: () => {} }
}

it('renders each country report for the requested country without changing the world', () => {
  // Brazil starts with the first propulsion design.
  const props = { ...profile(), id: 'f3' }
  const w = props.save.world
  const f = w.factions[props.id]
  f.project = 'propulsion'
  f.research = 0.415
  w.relations[relationKey(f.id, 'f0')] = -81
  const before = structuredClone(w)
  const cases = [
    ['基本情報', f.name, '国家の価値観', w.bases[f.capitalId].name],
    ['領土', w.bases[f.capitalId].name, '首都', '地球'],
    ['軍事', '総合軍事力', '遠征艦隊', '国内の軍需備蓄'],
    ['外交', w.factions.f0.name, '全面禁輸', '-81'],
    ['技術', '化学ロケット', '核熱推進', '42%'],
  ]
  for (const [page, ...labels] of cases) {
    const html = renderToStaticMarkup(<Country {...props} page={page} />)
    for (const label of labels) expect(html).toContain(label)
    expect(html).not.toMatch(/undefined|NaN|Infinity/)
  }
  expect(w).toEqual(before)
})

it('shows each value as two opposed traits leaning to one side', () => {
  const props = profile()
  const f = props.save.world.factions[props.id]
  f.values.military = 20
  f.values.welfare = 80
  f.values.science = 50
  const html = renderToStaticMarkup(<Country {...props} page="基本情報" />)
  for (const x of Object.values(axes)) {
    expect(html).toContain(x.low)
    expect(html).toContain(x.high)
  }
  expect(html).toContain('平和寄り 60')
  expect(html).toContain('福祉寄り 60')
  expect(html).toContain('伝統と科学の中間')
  expect(definitions[traitTerm('軍事')]).toBeTruthy()
  // Unrelated headings must not borrow the explanation of a trait.
  expect(termFor('軍事状況')).toBeUndefined()
})

it('reports a siege and applies the same nation selection on both sides of the conflict', () => {
  const props = profile()
  const w = props.save.world
  const target = w.bases.b1
  target.blockade = 'f0'
  w.wars.push({
    attacker: 'f0',
    defender: 'f1',
    targetId: target.id,
    shipId: 's1',
    started: w.day,
    supply: 61,
    siege: 33,
    cause: '補給路の争奪',
    prewarDamage: 0,
  })
  const html = renderToStaticMarkup(<Country {...props} page="軍事" />)
  for (const label of [
    '防衛',
    w.factions.f0.name,
    target.name,
    '封鎖中',
    '61%',
    '33%',
  ])
    expect(html).toContain(label)
  expect(
    renderToStaticMarkup(<Country {...props} id="f0" page="軍事" />),
  ).toContain('攻撃')
})

it('separates the controlled treasury and tariff views without repeating navigation', () => {
  const { save, id, goNation } = profile()
  const { world } = save
  for (let i = 1; i <= 120; i++) {
    step(world)
    if (i % 30 === 0)
      save.series.push({
        day: world.day,
        fiscal: fiscalSnapshot(world),
        data: {},
      })
  }
  // Force a second page independently of the economy's choice of suppliers.
  world.deals = Object.values(world.factions)
    .filter((f) => f.id !== id)
    .slice(0, 5)
    .map((f) => ({
      seller: f.id,
      buyer: id,
      from: f.capitalId,
      to: world.factions[id].capitalId,
      day: world.day,
      item: 0,
      quantity: 1,
      value: 1,
      profit: 0,
      tariff: 0,
    }))
  const props = { save, id, goNation, years: 0 }
  const balance = renderToStaticMarkup(<Finance {...props} mode="財政" />)
  const duties = renderToStaticMarkup(<Finance {...props} mode="貿易" />)
  for (const html of [balance, duties]) {
    expect(html).not.toContain('財政を表示する国')
    expect(html).not.toContain('全期間')
    expect(html).not.toMatch(/undefined|NaN|Infinity/)
  }
  expect(balance).toContain('歳入・歳出の推移')
  expect(balance).not.toContain('finTrade')
  expect(duties).not.toContain('歳入内訳')
  expect(duties).toContain('finTrade')
  const { partners } = tradingPartners(
    world,
    world.factions[id],
    Object.values(world.factions),
  )
  expect(duties).toContain(partners[0].name)
  expect(duties).toContain(partners[4].name)
})

it('distinguishes the overlord from customs unions on the diplomatic page', () => {
  const props = profile()
  const { world } = props.save
  world.factions.f0.overlordId = props.id
  const html = renderToStaticMarkup(
    <Country {...props} page="外交" goPage={() => {}} />,
  )
  expect(html).toContain('宗主国・属国 1か国')
  expect(html).not.toContain('優遇貿易協定 0か国')
  expect(html).toContain('協定の評価と品目別関税')
})
