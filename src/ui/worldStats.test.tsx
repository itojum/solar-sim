import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { gdpSnapshot } from '../sim/accounts'
import { bodyPopulation } from '../sim/bodyStats'
import type { Save } from '../worker/types'
import { IndustryMix, WorldStats } from './WorldStats'
import { PageSize } from './Pages'

function page(save: Save, page: string, years = 0) {
  const html = renderToStaticMarkup(
    <PageSize.Provider value={40}>
      <WorldStats
        save={save}
        years={years}
        page={page}
        goNation={() => {}}
        goBody={() => {}}
      />
    </PageSize.Provider>,
  )
  expect(html).not.toMatch(/NaN|undefined|Infinity/)
  return html
}
it('all world pages support legacy saves without GDP collection', () => {
  const world = createWorld(17)
  delete world.accountsDay
  delete world.bodyAccounts
  for (const f of Object.values(world.factions)) delete f.accounts
  const html = [
    '全体像',
    '人口・GDP推移',
    '国家・天体ランキング',
    '生産・貿易',
    '技術・軍事',
  ].map((t) => page({ world, version: 1, series: [] }, t))
  expect(html[0]).not.toContain('次の記録から')
  expect(html[1]).toContain('次の記録から')
  for (const f of Object.values(world.factions))
    expect(html[2]).toContain(f.name)
  expect(html[2]).toContain('地球')
  expect(html[3]).toContain('初回の30日分')
  expect(html[4]).toContain('技術水準と軍事力')
  expect(html[4]).toContain('効率レベルは最大10、その他の分野は最大5')
  expect(html[4]).toContain(' / 55')
})
it('calculates growth against a year outside the chart interval and keeps gaps in legacy GDP', () => {
  const world = createWorld(17)
  for (let i = 0; i < 30; i++) step(world)
  const gdp = gdpSnapshot(world)!
  const real = gdpSnapshot(world, 'real')!
  world.usdPerCr = 128e12 / Object.values(gdp.body).reduce((v, n) => v + n, 0)
  const pop = bodyPopulation(world)
  const reduce = (x: Record<string, number>, factor: number) =>
    Object.fromEntries(Object.entries(x).map(([id, n]) => [id, n / factor]))
  const save: Save = {
    world,
    version: 1,
    series: [
      {
        day: world.day - 366,
        data: {},
        population: reduce(pop, 2),
        gdp: { ...gdp, body: reduce(gdp.body, 1.25) },
        realGdp: { ...real, body: reduce(real.body, 1.1) },
      },
      { day: world.day - 30, data: {}, population: pop },
    ],
  }
  const html = page(save, '全体像', 1)
  for (const delta of ['+100%', '+25%', '+10%']) expect(html).toContain(delta)
  expect(html).toContain('128兆 Cr')
  expect(html).toContain('1人当たり名目GDP')
  expect(html).toContain('IMFの2026年世界名目GDP推計')
  const production = page(save, '生産・貿易')
  expect(production).toContain('国際貿易額')
  expect(production).toContain('核燃料')
})
it('limits the conflict and independence list to the requested years', () => {
  const world = createWorld(11)
  world.chronicle.push(
    {
      day: world.day - 800,
      kind: 'war',
      actors: [],
      byPlayer: false,
      text: '古い開戦',
    },
    {
      day: world.day - 60,
      kind: 'independence',
      actors: [],
      byPlayer: false,
      text: '新しい独立',
    },
  )
  const save: Save = { world, version: 1, series: [] }
  expect(page(save, '技術・軍事')).not.toContain('古い開戦')
  expect(page(save, '紛争・独立')).toContain('古い開戦')
  expect(page(save, '紛争・独立', 1)).not.toContain('古い開戦')
  expect(page(save, '紛争・独立', 1)).toContain('新しい独立')
})
it('shows the calibrated starting amount while keeping the first month of transactions separate', () => {
  const world = createWorld(17),
    save: Save = { world, version: 1, series: [] }
  const html = page(save, '全体像')
  expect(html).toContain('128兆 Cr')
  expect(html).toContain('国家別構成')
  expect(page(save, '生産・貿易')).toContain('開始時の推計')
})

it('computes GDP per resident at closing and counts each export once in displayed Cr', () => {
  const world = createWorld(17)
  world.day += 30
  world.usdPerCr = 2
  world.bodyAccounts = {
    earth: { ...world.bodyAccounts!.earth, gdp: 125, residents: 20000 },
  }
  const save: Save = {
    version: 1,
    world,
    series: [
      {
        day: world.day,
        data: {},
        trade: { earth: [12, 12], mars: [4, 4], f0: [12, 12], b0: [12, 12] },
      },
    ],
  }
  expect(page(save, '全体像')).toContain('0.0125 Cr')
  expect(page(save, '貿易推移')).toContain('>32 Cr</b>')
})
it('shows the industry estimates from the last closing in the all-years view', () => {
  const world = createWorld(2026)
  const first = world.day
  for (let i = 0; i < 15; i++) step(world)
  const save: Save = {
    world,
    version: 3,
    series: [
      { day: first, data: {}, mix: [4, 4, 4, 17, 8, 18, 7, 9, 6, 7, 7, 9] },
    ],
  }
  const html = page(save, '人口・GDP推移')
  expect(html).not.toContain('economy42.html')
  const mix = renderToStaticMarkup(<IndustryMix save={save} years={0} />)
  expect(mix).toContain('産業別の実質付加価値構成')
  expect(mix).toContain('情報通信 7.0%')
  expect(mix).toContain('economy42.html')
})

it('offers annual production by item and scope, omitting years with no production records', () => {
  const world = createWorld(2026)
  const first = world.day + 30
  world.day = first + 360
  const save: Save = {
    world,
    version: 3,
    series: [
      { day: first, data: {} },
      { day: world.day, data: {}, output: [['b0', 'f0', 'earth', [25]]] },
    ],
  }
  const html = page(save, '品目別産出量')
  for (const text of [
    '水の産出量の推移',
    '世界全体',
    '天体別',
    '国別',
    '拠点別',
    '25 単位',
    '空欄',
  ])
    expect(html).toContain(text)
  expect(page(save, '品目別産出量', 0.5)).not.toContain('旧セーブ')
})
