import type { Sample } from '../worker/types'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import {
  back,
  isDetail,
  detailPages,
  switchSection,
  start,
  visit,
  switchView,
  statisticsPages,
  type Navigation,
} from './navigation'
import Analysis from './Analysis'
import { PageSize, pageSize } from './Pages'
const noop = () => {}
const world = createWorld(17)
function render(nav: Navigation, rows = pageSize) {
  return renderToStaticMarkup(
    <PageSize.Provider value={rows}>
      <Analysis
        save={{ world, version: 1, series: [] }}
        nav={nav}
        navigate={noop}
        jump={noop}
        send={noop}
        openBase={noop}
        openShip={noop}
      />
    </PageSize.Provider>,
  )
}
it('splits world indicators and historical charts into distinct destinations', () => {
  const summary = render(start),
    charts = render(switchView(start, false))
  expect(summary).toContain('世界統計を開く')
  expect(summary).not.toContain('国家別構成')
  const shares = render(visit(start, { part: '国別・天体別' }))
  expect(shares).toContain('国家別構成')
  expect(summary).not.toContain('人口の推移（人）')
  expect(summary).not.toContain('グラフ期間')
  expect(charts).toContain('グラフ期間')
  expect(charts).toContain('人口の推移（人）')
  expect(charts).not.toContain('GDPの推移（年換算・Cr）')
  expect(charts).not.toContain('国家・天体ランキング')
  expect(charts).not.toContain('国家別構成')
  expect(summary).toContain('一覧・順位')
  expect(charts).not.toContain('世界統計を開く')
})
it('preserves scope, period, selected subject and specific chart when changing views', () => {
  const current = { ...start, years: 50 }
  const base = visit(current, {
    section: '拠点別統計',
    page: 'GDP推移',
    base: 'b2',
  })
  const profile = switchView(base, true)
  expect(profile.current).toMatchObject({
    section: '拠点別統計',
    base: 'b2',
    page: '経済',
  })
  expect(render(profile)).toContain(world.bases.b2.name)
  expect(render(profile)).not.toContain('グラフ期間')
  const again = switchView(profile, false)
  expect(again.current).toEqual(base.current)
  expect(again.years).toBe(50)
  expect(back(again)).toEqual(profile)
  const body = visit(profile, { section: '天体統計', body: 'mars' })
  expect(switchView(body, false).current).toMatchObject({
    section: '天体統計',
    page: '人口',
    body: 'mars',
  })
  expect(statisticsPages('国別統計')).not.toContain('基本情報')
  expect(statisticsPages('航路')).toHaveLength(0)
  expect(detailPages('航路')).toContain('艦隊')
  const routes = visit(current, { section: '航路', page: '定期航路・造船' })
  expect(isDetail(switchView(routes, true).current)).toBe(true)
  expect(switchView(switchView(routes, false), true).current).toEqual(
    routes.current,
  )
})
it('identifies merged nations in the selected country control', () => {
  const w = createWorld(17)
  w.factions.f1.mergedInto = 'f0'
  const nav = visit(start, { section: '国別統計', page: '歴史', nation: 'f1' })
  const html = renderToStaticMarkup(
    <Analysis
      save={{ world: w, version: 1, series: [] }}
      nav={nav}
      navigate={noop}
      jump={noop}
      send={noop}
      openBase={noop}
      openShip={noop}
    />,
  )
  expect(html).toContain(w.factions.f1.name + '（合併済）')
})

it('keeps negotiation actions in diplomacy and leaves only the national profile in overview', () => {
  const nation = visit(start, { section: '国別統計', nation: 'f1' })
  const profile = render(nation)
  expect(profile).toContain('主要人物')
  expect(render(visit(nation, { part: '政治' }))).toContain('外交を開く')
  expect(profile).not.toContain('属国化を要求')
  expect(profile).not.toContain('主権と属国')
  const diplomacy = render(visit(nation, { page: '外交' }))
  expect(diplomacy).toContain('主権と属国')
  expect(diplomacy).toContain('属国化を要求')
  expect(diplomacy).not.toContain('人物一覧')
  const people = render(visit(nation, { page: '主要人物' }))
  expect(people).toContain('物故者')
  expect(people).not.toContain('属国化を要求')
})

it('displays physical conditions and live sites separately from planetary comparisons', () => {
  const body = visit(start, { section: '天体統計', body: 'earth' })
  const overview = render(body)
  expect(overview).toContain('主要拠点')
  expect(render(visit(body, { page: '天体環境' }))).toContain('表面重力')
  expect(overview).toContain('船舶の動き')
  expect(overview).toContain('太陽系全体に占める地球の割合')
  const population = render(visit(body, { page: '人口' }))
  expect(population).not.toContain('太陽系全体に占める地球の割合')
  expect(population).toContain('居住人口の推移')
  expect(population).not.toContain('船舶の動き')
})

it('provides a dedicated facilities page in each local statistical scope', () => {
  for (const section of ['国別統計', '天体統計', '拠点別統計'] as const) {
    expect(detailPages(section)).toContain('施設')
    expect(detailPages(section)).not.toContain('雇用・賃金')
    expect(statisticsPages(section)).not.toContain('施設')
    expect(statisticsPages(section)).toContain('雇用・賃金推移')
    const destination = visit(start, {
      section,
      page: '施設',
      nation: 'f0',
      body: 'earth',
      base: section === '拠点別統計' ? 'b0' : undefined,
    })
    expect(render(destination)).toContain('bizBoard')
    const economy = render(visit(destination, { page: '経済' }))
    const jobs = render(visit(destination, { page: '経済', part: '雇用' }))
    expect(jobs).toContain('laborSummary')
    expect(economy).not.toMatch(/産業別付加価値|国家別の比較/)
    expect(economy).toContain('acctKPIs')
    expect(economy).not.toContain('laborSummary')
    expect(jobs).not.toContain('acctKPIs')
    const profile = switchView(destination, false)
    expect(switchView(profile, true).current).toEqual(destination.current)
    const labor = render(visit(profile, { page: '雇用・賃金推移' }))
    expect(labor).toContain('労働人口・雇用')
    expect(labor).toContain('グラフ期間')
    expect(labor).not.toContain('属国化を要求')
    expect(render(profile)).not.toContain('bizBoard')
    expect(render(visit(destination, { page: '経済' }))).not.toContain(
      'bizBoard',
    )
  }
})

it('retains the selected nation and each subject when opening another scope or mode', () => {
  const country = visit(
    { ...start, years: 10 },
    { section: '国別統計', page: '外交', nation: 'f2' },
  )
  const body = visit(country, {
    section: '天体統計',
    page: '天体環境',
    body: 'mars',
  })
  const base = visit(body, { section: '拠点別統計', base: 'b0', body: 'earth' })
  const nation = switchSection(base, '国別統計', 'f0')
  expect(nation.current).toMatchObject({ nation: 'f2', page: '外交' })
  const wages = visit(switchView(nation, false), { page: '雇用・賃金推移' })
  expect(wages.current.nation).toBe('f2')
  expect(switchView(wages, true).current).toEqual({
    ...nation.current,
    page: '経済',
    part: '雇用',
  })
  const next = visit(wages, { nation: 'f3' })
  expect(switchView(next, true).current.nation).toBe('f3')
  const planet = switchSection(next, '天体統計', 'f0')
  expect(planet.current.body).toBe('mars')
  expect(switchView(planet, true).current.page).toBe('天体環境')
  expect(switchSection(planet, '拠点別統計', 'f0').current.base).toBe('b0')
  expect(planet.years).toBe(10)
})

it('separates item-level ledgers from economic comparisons', () => {
  const country = visit(start, { section: '国別統計', nation: 'f0' })
  const economic = render(visit(country, { page: '経済' }))
  const graph = render(visit(country, { page: 'GDP推移' }))
  expect(economic).not.toContain('品目別需給')
  expect(render(visit(country, { page: '資源' }))).toContain('残り日数')
  expect(graph).not.toContain('acctKPIs')
  expect(economic).toContain('GDPデフレーター')
  expect(graph).not.toContain('品目別需給')
  expect(graph).toContain('名目・実質GDPの推移')
  expect(economic).not.toContain('主権と属国')
  const partners = { page: '貿易・関税', part: '相手国' }
  expect(render(visit(country, partners))).toContain('貿易のある国')
  expect(render(visit(country, { page: '貿易推移' }))).not.toContain(
    '貿易のある国',
  )
})

it('keeps country pages bounded independently of planet pages', () => {
  const planets = render(visit(start, { page: '天体一覧' }), 50)
  expect(planets).toContain('カロン')
  expect(planets).toContain('準惑星')
  expect(planets).toContain('海王星')
  const countries = render(visit(start, { page: '国家一覧' }))
  expect(countries).toContain('国の次のページ')
  expect(
    Object.values(world.factions).filter((f) => countries.includes(f.name)),
  ).toHaveLength(4)
})

it('provides paired detail and time-series views at every scope', () => {
  for (const section of [
    '世界統計',
    '国別統計',
    '天体統計',
    '拠点別統計',
  ] as const) {
    for (const page of statisticsPages(section)) {
      const selected = visit(start, {
        section,
        page,
        body: 'earth',
        nation: 'f1',
        base: section === '拠点別統計' ? 'b1' : undefined,
      })
      const details = switchView(selected, true)
      expect(isDetail(details.current)).toBe(true)
      expect(render(details)).not.toContain('グラフ期間')
      const graph = render(selected)
      expect(graph).toContain('グラフ期間')
      expect(graph).not.toContain('歳出の構成比')
      expect(graph).not.toContain('laborSummary')
      expect(graph).not.toContain('品目別需給')
      expect(switchView(details, false).current).toEqual(selected.current)
    }
  }
})

it('shows settlement coverage for the current calendar year and keeps monthly controls out of trade statistics', () => {
  const w = createWorld(17)
  const opening = w.day
  w.day = w.accountsDay = opening + 420
  const series: Sample[] = Array.from({ length: 14 }, (_, i) => ({
    day: opening + (i + 1) * 30,
    closing: true,
    data: {},
    trade: { f0: [100, 25] },
    regionPeriod: {},
    movements: {},
  }))
  const html = renderToStaticMarkup(
    <Analysis
      save={{ world: w, version: 3, series }}
      nav={visit(start, {
        section: '国別統計',
        page: '貿易推移',
        nation: 'f0',
      })}
      navigate={noop}
      jump={noop}
      send={noop}
      openBase={noop}
      openShip={noop}
    />,
  )
  expect(html).toContain('2027年は')
  expect(html).toContain('決算2期分（途中集計）')
  expect(html).toContain('貿易収支の推移（年計 Cr）')
  expect(html).not.toContain('12期移動平均')
})
