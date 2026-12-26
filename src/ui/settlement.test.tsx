import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { empty } from '../sim/core'
import { Settlement, BasePopulation } from './Settlement'
import { Detail } from './Detail'
import { FleetPanel } from './FleetPanel'
import { date } from './common'
import type { Save } from '../worker/types'

const noop = () => {}
it('selecting a settlement replaces the list with just that base and a back action', () => {
  const w = createWorld(33)
  const [base, other] = Object.values(w.bases)
  const render = (mode: 'base' | 'planet') =>
    renderToStaticMarkup(
      <Detail
        w={w}
        body="earth"
        base={base}
        shipId=""
        mode={mode}
        tab={1}
        fid=""
        setTab={noop}
        setFid={noop}
        choose={noop}
        openBase={noop}
        openShip={noop}
        intervene={noop}
        inspectShip={noop}
        clearShip={noop}
      />,
    )
  const list = render('planet')
  expect(list).toContain(other.name)
  expect(list).not.toContain('拠点GDP')
  const page = render('base')
  expect(page).toContain('拠点一覧に戻る')
  expect(page).toContain(base.name)
  expect(page).toContain('損傷率')
  expect(page).not.toContain(other.name)
  expect(page).not.toContain('<details')
})
it('selecting a ship opens only its detail and leaves navigation back to the fleet', () => {
  const w = createWorld(33)
  for (const id of ['s1', 's2'])
    w.ships[id] = {
      id,
      name: 'テスト船' + id,
      kind: 'cargo',
      bodyId: 'earth',
      cargo: empty(),
      ownerId: 'f0',
      dvLeft: 9,
      strength: 0,
      passengers: 0,
    }
  const html = renderToStaticMarkup(
    <FleetPanel
      w={w}
      shipId="s1"
      openShip={noop}
      closeUp={noop}
      clear={noop}
    />,
  )
  expect(html).toContain('艦隊一覧に戻る')
  expect(html).toContain('テスト船s1')
  expect(html).not.toContain('テスト船s2')
  expect(html).not.toContain('運航目的')
})
it('provides settlement navigation, local conditions and a graph only from known population samples', () => {
  const world = createWorld(33)
  const base = world.bases.b0
  const save: Save = {
    version: 1,
    world,
    series: [{ day: world.day, data: {} }],
  }
  world.day += 60
  const overview = renderToStaticMarkup(
    <Settlement
      save={save}
      base={base}
      goBody={noop}
      goNation={noop}
      openBase={noop}
    />,
  )
  for (const text of [
    'ゲーム画面で開く',
    world.factions[base.ownerId].name,
    '名目GDP',
    '緯度・経度',
    '備蓄',
    '損傷率',
    '設備稼働率',
    base.weather.name,
  ])
    expect(overview).toContain(text)
  const graph = () =>
    renderToStaticMarkup(<BasePopulation save={save} base={base} />)
  expect(graph()).toContain('2回目の記録')
  save.series.push({
    day: world.day - 30,
    data: {},
    basePopulation: { [base.id]: Math.round(base.population) - 123 },
  })
  expect(graph()).toContain('class="an-chart"')
  expect(graph()).toContain('123 人')
  expect(graph()).toContain(date(world.day - 30))
  expect(graph()).not.toContain(date(world.day - 60))
  expect(overview + graph()).not.toMatch(/NaN|Infinity|undefined/)
})

it('distinguishes measured self-sufficiency and reserve duration from capacity limits', () => {
  const world = createWorld(21),
    base = world.bases.b0
  const save: Save = { world, version: 1, series: [] }
  const render = () =>
    renderToStaticMarkup(
      <Settlement
        save={save}
        base={base}
        goBody={noop}
        goNation={noop}
        openBase={noop}
      />,
    )
  expect(render()).toContain('初回集計前')
  world.day += 30
  world.accountsDay = world.day
  const p = base.plant!
  base.population = 100
  p.inputs.fill(0)
  p.made[3] = 180
  p.used[3] = 240
  base.stock.food = 60
  p.made[0] = 90
  p.used[0] = 60
  p.made[2] = 0
  p.used[2] = 0
  const html = render()
  expect(html).toContain('持続可能な住宅容量の目安')
  expect(html).toContain('現地生産上限 / 日')
  expect(html).toContain('30日合計 180">6</td>')
  expect(html).toContain('30日合計 240">8</td>')
  expect(html).toContain(
    // 60 / 8 = 7.5 and 60 / 2 = 30 days, less what decays in the meantime.
    '75%</td><td title="60">60</td><td>7.4日</td><td>29日</td>',
  )
  expect(html).toContain('150%</td>')
  expect(html).toContain('減少なし')
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
  delete base.plant
  expect(render()).not.toMatch(/NaN|Infinity|undefined/)
})

it('uses only days since settlement when the first reporting period is short', () => {
  const world = createWorld(22)
  const base = world.bases.b0
  world.day += 30
  world.accountsDay = world.day
  base.founded = world.day - 5
  base.population = 100
  base.plant!.inputs.fill(0)
  base.plant!.made[3] = 10
  base.plant!.used[3] = 25
  base.stock.food = 15
  const html = renderToStaticMarkup(
    <Settlement
      save={{ world, version: 1, series: [] }}
      base={base}
      goBody={noop}
      goNation={noop}
      openBase={noop}
    />,
  )
  expect(html).toContain('5日合計 10">2</td>')
  expect(html).toContain(
    '40%</td><td title="15">15</td><td>3日</td><td>5日</td>',
  )
})

it('shows uncapped production separately from actuals and avoids undefined ratios for zero consumption', () => {
  const world = createWorld(23)
  const base = Object.values(world.bases).find((b) => b.kind === 'station')!
  world.day += 30
  world.accountsDay = world.day
  base.plant!.made.fill(0)
  base.plant!.used.fill(0)
  const html = renderToStaticMarkup(
    <Settlement
      save={{ world, version: 1, series: [] }}
      base={base}
      goBody={noop}
      goNation={noop}
      openBase={noop}
    />,
  )
  expect(html.match(/上限なし/g)).toHaveLength(3)
  expect(html).not.toContain('減少なし')
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
})

it('flags exhaustion when rationed consumption matches production but cannot meet local needs', () => {
  const world = createWorld(18)
  const base = world.bases.b0
  base.population = 10000
  world.accountsDay = world.day += 30
  // 10k people need 2.52 water/day plus 2 used by industry. Only half is served.
  const p = base.plant!
  p.made[0] = p.used[0] = 67.8
  p.inputs[0] = 60
  base.stock.water = 0
  const html = renderToStaticMarkup(
    <Settlement
      save={{ world, version: 1, series: [] }}
      base={base}
      goBody={noop}
      goNation={noop}
      openBase={noop}
    />,
  )
  expect(html).toContain('必要量 / 日')
  expect(html).toContain('50%<small class="supportWarning">備蓄枯渇')
  expect(html).toContain('<td title="0">0</td><td>0日</td><td>0日</td>')
})
it('does not double count autonomous mine demand included in industrial inputs', () => {
  const world = createWorld(18)
  const base = world.bases.b0
  base.unmanned = true
  world.accountsDay = world.day += 30
  const p = base.plant!
  p.made[0] = p.used[0] = p.inputs[0] = 270
  base.stock.water = 18
  const html = renderToStaticMarkup(
    <Settlement
      save={{ world, version: 1, series: [] }}
      base={base}
      goBody={noop}
      goNation={noop}
      openBase={noop}
    />,
  )
  expect(html).toContain(
    '100%</td><td title="18">18</td><td>2日</td><td>減少なし</td>',
  )
})
