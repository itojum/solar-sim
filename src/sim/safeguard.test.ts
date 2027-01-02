import { expect, it } from 'vitest'
import { createWorld, relationKey } from './index'
import { bookSale } from './accounts'
import {
  ordinaryTariff,
  reviewPolicies,
  tradeCalendar,
  tariff,
  treatyInfo,
} from './tariff'
import { assessDuties, type TradePeriod } from './dutyPolicy'
import { reviewSafeguards, safeguard, reviewDelay } from './safeguard'

const steel = 15
const goods = () => Array<number>(40).fill(0)
function fixture() {
  const w = createWorld(77)
  const f = w.factions.f1
  const rows: TradePeriod[] = []
  const capacity = goods()
  w.day += 360
  for (let j = 0; j < 12; j++) {
    rows.push({
      day: w.day - 30 * (11 - j),
      balance: 0,
      gdp: 100,
      incoming: goods(),
      made: goods(),
      used: goods(),
    })
  }
  f.tradeWindow = rows
  function shock(
    item: number,
    before = 10,
    now = 60,
    made = 40,
    available = 100,
  ) {
    capacity[item] = available
    rows.forEach((row, j) => {
      row.incoming[item] = j < 9 ? before : now
      row.made[item] = j < 9 ? 90 : made
      row.used[item] = 100
    })
  }
  function review() {
    assessDuties(
      w,
      f,
      capacity,
      () => 0.1,
      () => 0.55,
    )
    reviewSafeguards(w, f)
  }
  function later(days: number) {
    w.day += days
    for (const row of rows) row.day += days
    review()
  }
  return { w, f, rows, review, shock, later }
}

it('compares monthly quantities across 9 and 3 periods and caps an importer-specific safeguard at twelve points', () => {
  const { w, f, rows, review, shock } = fixture()
  shock(steel)
  rows[0].incoming[steel] = 90
  for (let i = 1; i < 9; i++) rows[i].incoming[steel] = 0
  rows[9].incoming[steel] = 40
  rows[11].incoming[steel] = 80
  const events = w.chronicle.length
  review()
  review()
  expect(safeguard(w, f, steel)).toMatchObject({
    rate: 0.12,
    started: w.day,

    baseline: 10,
    recent: 60,
    outputBefore: 90,
    outputNow: 40,
  })
  const duration = safeguard(w, f, steel)!.until - w.day
  expect(duration).toBeGreaterThanOrEqual(138)
  expect(duration).toBeLessThanOrEqual(231)
  expect(safeguard(w, w.factions.f0, steel)).toBeUndefined()
  expect(safeguard(w, f, steel + 1)).toBeUndefined()
  expect(w.chronicle.slice(events)).toEqual([
    expect.objectContaining({
      kind: 'diplomacy',
      actors: [f.id],
      bodyId: 'earth',
      byPlayer: false,
      text: expect.stringMatching(
        new RegExp('鋼材.*緊急関税.*' + duration + '日.*12ポイント'),
      ),
    }),
  ])
})

it('uses spare capacity after reserving local needs and allows a material surge from a zero baseline', () => {
  const { w, f, review, shock } = fixture()
  shock(15, 0, 30, 70)
  shock(16, 0, 30, 70, 80)
  shock(17, 0, 30, 70, 72)
  shock(18, 0, 30, 70, 0)
  review()
  expect(safeguard(w, f, 15)?.rate).toBe(0.06)
  expect(safeguard(w, f, 16)?.rate).toBe(0.03)
  expect(safeguard(w, f, 17)).toBeUndefined()
  expect(safeguard(w, f, 18)).toBeUndefined()
})

it('applies the same injury test to water, food, oxygen and medicine', () => {
  const { w, f, review, shock } = fixture()
  for (const i of [0, 3, 5, 28]) shock(i)
  review()
  for (const i of [0, 3, 5, 28]) expect(safeguard(w, f, i)).toBeDefined()
})

it('rejects minor increases, unchanged domestic output and a demand-driven recession', () => {
  const { f, rows, review, shock } = fixture()
  shock(15, 40, 50)
  shock(16, 0, 1)
  shock(17, 10, 60, 90)
  shock(18, 10, 60, 45)
  for (const row of rows.slice(-3)) row.used[18] = 50
  review()
  expect(f.safeguards).toBeUndefined()
})

it('does not extrapolate incomplete, gapped or stale closing history', () => {
  const { w, f, rows, review, shock } = fixture()
  shock(steel)
  const first = rows.shift()!
  review()
  expect(f.safeguards).toBeUndefined()
  first.day -= 30
  rows.unshift(first)
  review()
  expect(f.safeguards).toBeUndefined()
  first.day += 30
  w.day += 90
  review()
  expect(f.safeguards).toBeUndefined()
})

it('ends on the recorded day without renewal, announces once and only allows another measure after the cooldown', () => {
  const { w, f, review, shock, later } = fixture()
  shock(steel)
  const events = w.chronicle.length
  review()
  const first = safeguard(w, f, steel)!
  later(90)
  expect(safeguard(w, f, steel)).toBe(first)
  const copy = JSON.parse(JSON.stringify(w))
  copy.day = first.until - 1
  expect(safeguard(copy, copy.factions[f.id], steel)).toEqual(first)
  copy.day++
  expect(safeguard(copy, copy.factions[f.id], steel)).toBeUndefined()
  later(first.until - w.day)
  review()
  expect(w.chronicle).toHaveLength(events + 2)
  expect(w.chronicle.at(-1)?.text).toMatch(/鋼材.*緊急関税.*満了/)
  expect(safeguard(w, f, steel)).toBeUndefined()
  later(first.reapplyAfter - w.day - 1)
  expect(safeguard(w, f, steel)).toBeUndefined()
  later(1)
  expect(safeguard(w, f, steel)?.started).toBe(first.reapplyAfter)
  expect(w.chronicle).toHaveLength(events + 3)
})

it('collects the reviewed emergency rate on settlement and exempts members of the same customs union', () => {
  const { w, f, shock } = fixture()
  w.unionLedger = undefined
  for (const key in w.relations) w.relations[key] = 35
  shock(steel)
  w.bases[f.capitalId].plant!.available![steel] = 100
  reviewPolicies(w)
  expect(safeguard(w, f, steel)).toBeUndefined()
  w.day += reviewDelay(w, f)
  tradeCalendar(w)
  const seller = w.factions.f0
  const base = ordinaryTariff(w, f, steel)
  expect(treatyInfo(w, seller.id, f.id, steel)).toMatchObject({
    emergency: 0.12,
    until: safeguard(w, f, steel)!.until,
  })
  expect(tariff(w, seller.id, f.id, steel)).toBeCloseTo(base + 0.12)
  bookSale(w, w.bases[seller.capitalId], w.bases[f.capitalId], steel, 10, 5, 20)
  expect(w.unposted!.at(-1)!.tariff).toBeCloseTo(50 * (base + 0.12))
  f.customsPartner = seller.id
  seller.customsPartner = f.id
  w.relations[relationKey(f.id, seller.id)] = 95
  expect(tariff(w, seller.id, f.id, steel)).toBe(0)
  expect(tariff(w, f.id, f.id, steel)).toBe(0)
})
