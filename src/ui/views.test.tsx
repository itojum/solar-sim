import { sections, start, visit, back, type Section } from './navigation'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, stats } from '../sim'
import { Detail } from './Detail'
import Analysis from './Analysis'
import { Scene } from './Scene'
const noop = () => {}
it('renders Japanese resource, weather, faction and fleet panels for a new Earth', () => {
  const w = createWorld(2026)
  const controls = {
    w,
    body: 'earth',
    base: w.bases.b0,
    shipId: '',
    choose: noop,
    openBase: noop,
    openShip: noop,
  }
  for (const [tab, label] of [
    '国家分布',
    '損傷率',
    '外交関係',
    '艦隊',
  ].entries()) {
    const html = renderToStaticMarkup(
      <Detail
        {...controls}
        tab={tab}
        fid="f0"
        mode="base"
        setTab={noop}
        setFid={noop}
        intervene={noop}
        clearShip={noop}
        inspectShip={noop}
      />,
    )
    expect(html).toContain(label)
    if (tab === 2) expect(html).toContain('国家一覧')
    expect(html).not.toMatch(/NaN|undefined/)
  }
  const scene = renderToStaticMarkup(
    <Scene
      {...controls}
      mode="base"
      paused
      setMode={noop}
      layers={{
        ships: true,
        labels: true,
        orbits: true,
        belt: true,
        owners: true,
      }}
      toggle={noop}
    />,
  )
  expect(scene).toContain(w.bases.b0.weather.name)
})
it('renders all analysis subpages before the first day advances', () => {
  const world = createWorld(2026)
  const series = [
    {
      day: world.day,
      data: Object.fromEntries(
        Object.keys(world.factions).map((k) => [k, stats(world, k)]),
      ),
    },
  ]
  for (const section of Object.keys(sections) as Section[])
    for (const page of sections[section]) {
      const html = renderToStaticMarkup(
        <Analysis
          save={{ world, series, version: 1 }}
          nav={visit(start, { section, page })}
          navigate={noop}
          jump={noop}
          send={noop}
          openBase={noop}
          openShip={noop}
        />,
      )
      expect(html.length).toBeGreaterThan(400)
      expect(html).not.toContain('<select')
      expect(html).not.toMatch(/NaN|undefined/)
    }
})

it('separates market results from facility records on the selected body', async () => {
  const w = createWorld(2026)
  const { found } = await import('../sim/economy')
  const { updateMarkets } = await import('../sim/market')
  found(w, w.factions.f0, 'colony', 'moon', '港湾地区', 3000)
  updateMarkets(w)
  w.usdPerCr = 3
  w.transactions = [
    {
      owner: 'f0',
      day: w.day,
      from: 'earth',
      to: 'moon',
      resource: 'food',
      quantity: 12,
      net: -9.5,
      forecast: 18,
    },
  ]
  const render = (page: string) =>
    renderToStaticMarkup(
      <Analysis
        nav={visit(start, {
          section: '天体統計',
          body: 'moon',
          page,
          part: page === '市場' ? '交易便' : undefined,
        })}
        navigate={noop}
        save={{ version: 1, world: w, series: [] }}
        send={noop}
        openBase={noop}
        openShip={noop}
        jump={noop}
      />,
    )
  const market = render('市場')
  const facilities = render('施設')
  for (const label of ['確定損益', '-28.5', 'Cr'])
    expect(market).toContain(label)
  expect(market).not.toContain('bizBoard')
  expect(market).not.toContain('現地の資源価格推移')
  const trend = render('市場価格推移')
  expect(trend).toContain('現地の資源価格推移')
  expect(trend).not.toContain('確定損益')
  expect(facilities).toContain('港湾地区')
  expect(facilities).not.toContain('確定損益')
})

it('restores countries and bases while retaining the chosen period', () => {
  const national = visit(start, {
    section: '国別統計',
    page: '財政',
    nation: 'f2',
  })
  const lunar = visit(national, {
    section: '天体統計',
    page: '拠点',
    body: 'moon',
    base: 'b9',
  })
  const next = visit({ ...lunar, years: 50 }, { section: '歴史' })
  expect(next.current.base).toBeUndefined()
  expect(back(next)).toEqual({ ...lunar, years: 50 })
  expect(back(back(next))).toEqual({ ...national, years: 50 })
})

it('keeps settlement identity across pages and scopes histories to the actual participants', () => {
  const world = createWorld(2026)
  const base = world.bases.b2
  const focused = visit(start, {
    section: '拠点別統計',
    base: base.id,
    body: base.bodyId,
  })
  const history = visit(focused, { page: '歴史' })
  expect(history.current.base).toBe(base.id)
  const entries = [
    [base.ownerId, base.id],
    ['f0', 'b0'],
  ]
  entries.forEach((actors, i) =>
    world.chronicle.push({
      text: '調査記録' + i,
      actors,
      day: world.day,
      kind: 'development',
      byPlayer: false,
    }),
  )
  const render = (nav: typeof start) =>
    renderToStaticMarkup(
      <Analysis
        save={{ world, series: [], version: 1 }}
        nav={nav}
        navigate={noop}
        jump={noop}
        send={noop}
        openBase={noop}
        openShip={noop}
      />,
    )
  const country = visit(history, {
    section: '国別統計',
    nation: base.ownerId,
    page: '歴史',
  })
  for (const page of [history, country]) {
    const html = render(page)
    expect(html).toContain('調査記録0')
    expect(html).not.toContain('調査記録1')
  }
  expect(render(visit(focused, { page: '資源' }))).toContain('残り日数')
  expect(render(visit(country, { page: '財政' }))).toContain('歳入の構成比')
  expect(render(visit(country, { page: '財政' }))).toContain('歳出の構成比')
})
