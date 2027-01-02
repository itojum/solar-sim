import { it, expect } from 'vitest'
import { createWorld, START_DAY } from './index'
import { countryTurn, decisionMonths, goodsTurn, onDuty, reviewCycle, reviewNow } from './rotation'
import { renewShifts } from './labor'

it('rotates ordinary reviews with a maximum wait of six periods', () => {
  const b = createWorld(2026).bases.b0
  for (const n of [12, 13, 24, 25, 60, 72, 120]) {
    const cycle = reviewCycle(n)
    expect(cycle).toBe(Math.min(6, Math.ceil(n / 12)))
    const sites = Array.from({ length: n }, (_, i) => ({ ...b, id: 'b' + i }))
    const seen = []
    for (let m = 0; m < cycle; m++) {
      const selected = sites.filter((site) =>
        onDuty(site, START_DAY + 30 * m, cycle),
      )
      expect(selected.length).toBeLessThanOrEqual(Math.ceil(n / cycle))
      seen.push(...selected)
    }
    expect(seen).toHaveLength(n)
    expect(new Set(seen).size).toBe(n)
  }
})

it('reopens reviews immediately on shortages and at new sites', () => {
  const b = createWorld(2026).bases.b0
  const day = START_DAY + 390
  Object.assign(b.stock, b.reserves)
  b.damage = 0
  expect(reviewNow(b, day, 3)).toBe(false)
  b.stock.water = 0
  expect(reviewNow(b, day, 3)).toBe(true)
  b.stock.water = b.reserves.water
  b.founded = day - 30
  expect(reviewNow(b, day, 3)).toBe(true)
})

it('pays current employees only and clears last period flows on renewal', () => {
  const b = createWorld(2026).bases.b0
  const l = b.labor!
  const shops = Object.values(b.businesses!)
  const x = shops.find((s) => s.workers)!
  x.state = '閉鎖'
  x.hired = 10
  x.reinvested = 15
  b.incomeRate = 0.11
  renewShifts(b, l.automation)
  expect(b.labor).toBe(l)
  expect(x.payroll).toBe(0)
  expect(x.hired).toBe(0)
  expect(x.reinvested).toBe(0)
  expect(l.payroll).toBeGreaterThan(0)
  expect(l.payroll).toBe(
    shops.reduce((sum, s) => sum + (s.workers ?? 0) * (s.wage ?? 0), 0),
  )
  expect(l.incomeTax).toBe(l.payroll * 0.11)
})

it('gives every country and every good one turn in each cycle', () => {
  const w = createWorld(2026)
  const days = Array.from({ length: decisionMonths }, (_, m) => START_DAY + 30 * m)
  for (const f of Object.values(w.factions))
    expect(days.filter((day) => countryTurn(f, day) !== undefined)).toHaveLength(1)
  for (let i = 0; i < 40; i++)
    expect(days.filter((day) => goodsTurn(i, day))).toHaveLength(1)
  // 担当国は月ごとに分かれ、どの月にも偏らない。
  const counts = days.map((day) =>
    Object.values(w.factions).filter((f) => countryTurn(f, day) !== undefined).length)
  expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
  // 次の担当では番号が1つ進む。
  const f = w.factions.f0
  const first = days.find((day) => countryTurn(f, day) !== undefined)!
  expect(countryTurn(f, first + 30 * decisionMonths)).toBe(countryTurn(f, first)! + 1)
  expect(countryTurn(f, first + 30, 1)).toBeDefined()
})
