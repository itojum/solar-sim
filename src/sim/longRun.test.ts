import { expect, it } from 'vitest'
import { solveRoute } from '../orbit'
import { createWorld } from './index'
import { empty, YEAR } from './core'
import { found } from './economy'
import { newFreighter } from './freighter'
import { launch } from './logistics'
import type { Save } from '../worker/types'
import { simulate, violations, type Row } from './longRun'

it('reports identical statistics for the same seed without false alarms', () => {
  const run = () => {
    const rows: Row[] = []
    expect(simulate(2026, 2, 1, (row) => rows.push(row))).toBe(0)
    return rows
  }
  const rows = run()
  expect(rows.map((r) => r.type)).toEqual(['period', 'period', 'summary'])
  expect(rows[1]).toMatchObject({ year: 2, abandoned: 0 })
  expect(run()).toEqual(rows)
})
it('continues the same statistics and world from a saved period', () => {
  const copy = (value: Save): Save => JSON.parse(JSON.stringify(value))
  const run = (start: number | Save, years: number) => {
    const rows: Row[] = []
    const saves: Save[] = []
    simulate(
      start,
      years,
      1,
      (row) => rows.push(row),
      (save, year) => {
        saves.push(copy(save))
        return 'year ' + year
      },
    )
    return { rows: rows.filter((r) => r.type === 'period'), saves }
  }
  const full = run(77, 3)
  // 読み込んだセーブは計算で書き換わるため、複製から再開する。
  const rest = run(copy(full.saves[0]), 2)
  expect(rest.rows).toEqual(full.rows.slice(1))
  expect(rest.saves[1]).toEqual(full.saves[2])
  // アプリの統計画面で、開始時からの推移を見られる。
  expect(full.saves[2].series.length).toBeGreaterThan(30)
})
it('skips a resumed outbound leg and counts the return with the same ship ID once', () => {
  const world = createWorld(2026)
  const home = world.bases.b0
  const owner = world.factions[home.ownerId]
  const port = found(world, owner, 'colony', 'moon', '月面港', 1000)
  const out = solveRoute('earth', 'moon', world.day, 2)!
  const ship = launch(world, 'cargo', owner, home, out, port.id, empty())
  ship.trade = true
  ship.freighter = newFreighter(owner, home.id, { mass: 0, volume: 0 })
  ship.returnRoute = solveRoute('moon', 'earth', world.day + 3, 7)!
  const rows: Row[] = []
  const save: Save = { version: 4, world, series: [] }
  simulate(save, 6 / YEAR, 2 / YEAR, (row) => {
    if (row.type === 'period') rows.push(row)
  })
  expect(world.ships[ship.id].route).toEqual(ship.returnRoute)
  expect(rows.map((row) => row.trips)).toEqual([{}, { trade: 1 }, {}])
  expect(rows.map((row) => row.peakShips)).toEqual([1, 1, 1])
})

it.each<[string, (w: ReturnType<typeof createWorld>) => void]>([
  ['在庫', (w) => (w.bases.b0.stock.fuel = -1)],
  ['人口', (w) => (w.bases.b0.population = NaN)],
  ['損傷', (w) => (w.bases.b0.damage = 1.5)],
  [
    '世界人口',
    (w) => Object.values(w.bases).forEach((b) => (b.population = 9)),
  ],
  ['開戦と講和', (w) => w.wars.push({ ...w.wars[0] })],
])('reports a broken %s', (label, damage) => {
  const w = createWorld(2026)
  expect(violations(w)).toEqual([])
  damage(w)
  expect(violations(w).join()).toContain(label)
})
