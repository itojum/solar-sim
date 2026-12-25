import { expect, it } from 'vitest'
import { createWorld } from './index'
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
