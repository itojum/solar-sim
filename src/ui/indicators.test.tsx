import { briefing } from './briefing'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { START_DAY, createWorld } from '../sim'
import type { Sample, Save } from '../worker/types'
import { development, entities } from './accountData'
import { Accounts } from './Accounts'
import { WorldStats } from './WorldStats'

function ledger(average = true): Save {
  const world = createWorld(63),
    series: Sample[] = []
  world.accountsDay = START_DAY + 24 * 30
  world.day = world.accountsDay + 24
  world.usdPerCr = 1
  const record = (value: number) => ({
    nation: { f0: value },
    body: { earth: value },
    base: { b0: value },
  })
  for (let k = 1; k <= 24; k++) {
    const factor = k <= 12 ? 1 : k === 24 ? 3 : 1.2
    const cpi = k <= 12 ? 100 : 110
    series.push({
      day: START_DAY + k * 30,
      closing: true,
      data: {},
      gdp: record(100 * factor),
      realGdp: record(k <= 12 ? 100 : 115),
      cpi: { f0: cpi, earth: cpi, b0: cpi, world: cpi },
    })
  }
  for (const row of [
    world.bases.b0,
    world.factions.f0,
    { accounts: world.bodyAccounts!.earth },
  ]) {
    row.accounts!.gdp = average ? 135 : 300
    row.accounts!.real = 115
    row.accounts!.cpi = 110
  }
  return { version: 1, world, series, average: { count: 12, mean: {} } }
}
function report(save: Save, average = true) {
  const row = entities(save.world, 'nation').find((r) => r.id === 'f0')!
  return development(save, 'nation', row, average)
}
it('compares two full sets of 12 closings and excludes command snapshots, never a mean with a point', () => {
  const save = ledger()
  save.series.splice(14, 0, {
    ...save.series[0],
    closing: false,
    day: START_DAY + 424,
  })
  const view = report(save)
  expect(view.points).toHaveLength(24)
  expect(view.nominalGrowth).toBeCloseTo(0.35)
  expect(view.growth).toBeCloseTo(0.15)
  expect(view.inflation).toBeCloseTo(0.1)
  expect(view.deflatorGrowth).toBeCloseTo(1.35 / 1.15 - 1)
  expect(view.deflator).toBeCloseTo((100 * 135) / 115)
  expect(view.points.at(-1)?.nominalGrowth).toBeCloseTo(2)
  expect(report(ledger(false), false).nominalGrowth).toBeCloseTo(2)
})
it('waits for complete history and respects gaps in older saves', () => {
  const save = ledger()
  delete save.series[0].cpi
  expect(report(save).inflation).toBeUndefined()
  expect(report(save).growth).toBeCloseTo(0.15)
  save.series.shift()
  expect(report(save).growth).toBeUndefined()
  expect(report(save).nominalGrowth).toBeUndefined()
  save.series = save.series.slice(-12)
  expect(report(save, false).growth).toBeUndefined()
})
it('shows consistent CPI, price changes and GDP growth in four scopes', () => {
  const save = ledger()
  const views = (['nation', 'body', 'base'] as const).map((scope, i) =>
    renderToStaticMarkup(
      <Accounts
        save={save}
        scope={scope}
        id={['f0', 'earth', 'b0'][i]}
        averaged
        part="detail"
        choose={() => {}}
        goNation={() => {}}
        openBase={() => {}}
      />,
    ),
  )
  views.push(
    renderToStaticMarkup(
      <WorldStats
        save={save}
        averaged
        years={0}
        page="全体像"
        goBody={() => {}}
        goNation={() => {}}
      />,
    ),
  )
  for (const [i, html] of views.entries()) {
    for (const word of [
      '名目成長率',
      '実質成長率',
      'GDPデフレーター',
      '消費者物価指数',
      '35%',
    ])
      expect(html, word + i).toContain(word)
    expect(html).not.toMatch(/undefined|NaN|Infinity/)
  }
  // Growth and inflation lead the page once, above its cards.
  const values = briefing({
    save,
    section: '国別統計',
    page: '経済',
    part: '概況',
    id: 'f0',
    bases: [],
    averaged: true,
  }).map((x) => x.value)
  expect(values).toEqual(expect.arrayContaining(['+15%', '+10%']))
})

it('explains the current nominal gap separately from the change since last year', () => {
  const save = ledger(false)
  const render = () =>
    renderToStaticMarkup(
      <Accounts
        save={save}
        scope="nation"
        id="f0"
        part="statistics"
        choose={() => {}}
        goNation={() => {}}
        openBase={() => {}}
      />,
    ).replace(/<[^>]+>/g, '')
  save.world.factions.f0.accounts!.gdp = 92
  expect(render()).toContain('GDPデフレーターは 80.00（前年比 -20%）')
  expect(render()).toMatch(/実質GDPを 20%\s*下回ります/)
  save.world.factions.f0.accounts!.gdp = 138
  expect(render()).toMatch(/実質GDPを 20%\s*上回ります/)
  save.world.factions.f0.accounts!.real = 0
  expect(render()).not.toContain('決算のGDPデフレーター')
})
