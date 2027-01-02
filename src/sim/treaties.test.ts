import { canTrade } from './national'
import { it, expect } from 'vitest'
import { createWorld, relationKey } from './index'
import { bookSale, closeAccounts } from './accounts'
import { negotiate } from './treaties'
import { tradeProfiles } from './tradeProfile'
import {
  regime,
  tariff,
  tariffAllowed,
  treatyInfo,
  ordinaryTariff,
  withTariffBook,
} from './tariff'

function fixture() {
  const w = createWorld(2026),
    a = w.factions.f0,
    b = w.factions.f1,
    key = relationKey(a.id, b.id)
  // Test the negotiated bilateral tiers without pre-existing regional preferences.
  w.unionLedger = undefined
  w.relations[key] = 95
  const profiles = tradeProfiles(w)
  for (const f of [a, b]) {
    f.values.trade = 95
    f.values.autonomy = 15
    profiles[f.id].need.fill(0.85)
    profiles[f.id].competitive.fill(0.9)
    profiles[f.id].protect.fill(false)
    profiles[f.id].unemployment = 0.03
  }
  for (let i = 0; i < 12; i++) {
    w.day += 30
    bookSale(w, w.bases.b0, w.bases.b1, 15, 10, 10, 0)
    bookSale(w, w.bases.b1, w.bases.b0, 16, 10, 10, 0)
    closeAccounts(w)
  }
  function review(n = 1) {
    for (let i = 0; i < n; i++) {
      w.day += 90
      negotiate(w, [a, b], profiles)
    }
  }
  return { w, a, b, profiles, key, review }
}
// 締めた期の表は変わらない前提で集計を再利用する。書き換えず新しい表に替える。
function supply(row: { suppliers?: Record<string, Record<number, number>> }, seller: string, value: number) {
  row.suppliers = { ...row.suppliers, [seller]: { ...row.suppliers![seller], 15: value } }
}

it('requires both sides to agree even when trust is high and only discounts selected imports', () => {
  const { w, a, b, profiles, review } = fixture()
  expect(regime(w, a.id, b.id)).toBe('通常通商')
  profiles[b.id].unemployment = 0.8
  profiles[b.id].protect[15] = true
  review()
  expect(regime(w, a.id, b.id)).toBe('通常通商')
  profiles[b.id].protect[15] = false
  profiles[b.id].unemployment = 0.05
  review()
  expect(regime(w, a.id, b.id)).toBe('優遇貿易協定')
  expect(tariff(w, a.id, b.id, 15)).toBeCloseTo(ordinaryTariff(w, b, 15) * 0.5)
  expect(tariff(w, a.id, b.id, 16)).toBe(ordinaryTariff(w, b, 16))
  expect(treatyInfo(w, a.id, b.id, 15)).toMatchObject({
    periods: 12,
    balance: 0,
  })
  const events = w.chronicle.length
  negotiate(w, [a, b], profiles)
  expect(w.chronicle).toHaveLength(events)
})
it('keeps treaty preferences separate from the shared national duty', () => {
  const { w, a, b, review } = fixture()
  review(9)
  const other = w.factions.f2
  other.overlordId = undefined
  w.relations[relationKey(b.id, other.id)] = 90
  expect(regime(w, a.id, b.id)).toBe('自由貿易協定')
  expect(regime(w, other.id, b.id)).toBe('通常通商')
  const imported = tariff(w, other.id, b.id, 15)
  expect(imported).toBeGreaterThan(0)
  for (const sellers of [
    [other, a],
    [a, other],
  ])
    withTariffBook(w, () => {
      for (const f of sellers)
        expect(tariff(w, f.id, b.id, 15)).toBe(f === other ? imported : 0)
    })
})

it('keeps contract eligibility in sync with duties across trade restrictions', () => {
  const { w, a, b, key, review } = fixture()
  review(9)
  for (const trust of [-45, -25, 14, 15, 44, 45, 95]) {
    w.relations[key] = trust
    const allowed = Array.from({ length: 40 }, (_, i) =>
      Number.isFinite(tariff(w, a.id, b.id, i)),
    )
    const parts = [34, 35, 36, 24]
    const canBuild = parts.every((i) => allowed[i])
    expect(tariffAllowed(w, a.id, b.id, parts)).toBe(canBuild)
    withTariffBook(w, () => {
      expect(tariffAllowed(w, a.id, b.id, parts)).toBe(canBuild)
      for (let i = 0; i < allowed.length; i++)
        expect(tariffAllowed(w, a.id, b.id, i)).toBe(allowed[i])
    })
  }
})

it('exempts nonprotected products under an FTA and integrates external duties only after sustained trust and trade', () => {
  const { w, a, b, profiles, key, review } = fixture()
  review(9)
  expect(regime(w, a.id, b.id)).toBe('自由貿易協定')
  profiles[b.id].protect[17] = true
  w.relations[key] = 78
  review(17)
  expect(tariff(w, a.id, b.id, 15)).toBe(0)
  expect(tariff(w, a.id, b.id, 17)).toBeGreaterThan(0)
  expect(regime(w, a.id, b.id)).toBe('自由貿易協定')
  w.relations[key] = 95
  review()
  expect(regime(w, a.id, b.id)).toBe('関税同盟')
  expect(tariff(w, a.id, b.id, 17)).toBe(0)
  for (const f of [a, b]) w.relations[relationKey(f.id, 'f2')] = 60
  expect(tariff(w, 'f2', a.id, 17)).toBe(tariff(w, 'f2', b.id, 17))
  w.relations[key] = -60
  expect(tariff(w, a.id, b.id, 15)).toBe(Infinity)
  review()
  expect(a.customsPartner).toBeUndefined()
  expect(w.chronicle.at(-1)?.text).toContain('離脱')
})
it('renegotiates persistent deficits, then withdraws and waits even after a recovery', () => {
  const { w, a, b, review } = fixture()
  review(9)
  b.duties = {
    day: w.day,
    periods: 12,
    gdp: 10000,
    balance: -1200,
    dependency: [],
    capacity: [],
    demand: [],
    adjustment: [],
  }
  for (const row of b.tradeWindow!) supply(row, a.id, 200)
  review(4)
  expect(regime(w, a.id, b.id)).toBe('優遇貿易協定')
  expect(treatyInfo(w, a.id, b.id, 15)?.balance).toBe(-1200)
  expect(w.chronicle.at(-1)?.text).toContain('再交渉')
  review(4)
  expect(regime(w, a.id, b.id)).toBe('通常通商')
  expect(w.chronicle.at(-1)?.text).toContain('離脱')
  b.duties.balance = 0
  for (const row of b.tradeWindow!) supply(row, a.id, 100)
  review(7)
  expect(regime(w, a.id, b.id)).toBe('通常通商')
  review()
  expect(regime(w, a.id, b.id)).toBe('優遇貿易協定')
})

it('allows civilian trade after peace and enforces wartime and strategic controls', () => {
  const { w, a, b, key } = fixture()
  for (const r of [-15, -12, -1, 0, 14]) {
    w.relations[key] = r
    expect(regime(w, a.id, b.id)).toBe('通常通商')
    expect(canTrade(w, b.id, a.id)).toBe(true)
    expect(tariff(w, a.id, b.id, 15)).toBe(ordinaryTariff(w, b, 15))
    expect(tariff(w, a.id, b.id, 21)).toBe(Infinity)
  }
  w.relations[key] = -44
  expect(regime(w, a.id, b.id)).toBe('経済制裁')
  expect(tariff(w, a.id, b.id, 15)).toBe(0.65)
  w.relations[key] = -45
  expect(canTrade(w, b.id, a.id)).toBe(false)
  expect(tariff(w, a.id, b.id, 3)).toBe(Infinity)
  w.relations[key] = 90
  w.wars.push({
    shipId: 's0',
    attacker: a.id,
    defender: b.id,
    targetId: 'b1',
    started: w.day,
    supply: 10,
    siege: 0,
    cause: 'test',
    prewarDamage: 0,
  })
  expect(canTrade(w, b.id, a.id)).toBe(false)
  expect(tariff(w, a.id, b.id, 3)).toBe(Infinity)
})

it('limits diplomatic restraint to substantial reciprocal deliveries', () => {
  const { w, a, b, key, review } = fixture()
  for (const f of [a, b]) {
    f.duties = {
      day: w.day,
      gdp: 10000,
      balance: 0,
      periods: 12,
      dependency: [],
      capacity: [],
      demand: [],
      adjustment: [],
    }
  }
  review()
  expect(w.treaties![key].restraint).toBe(0.3)
  for (const row of b.tradeWindow!) supply(row, a.id, 0)
  review()
  expect(w.treaties![key].restraint).toBe(0)
})

it('12期の取引実績と純益から関係が中立の二国も協定を結び、24期継続後に自由貿易へ進む', () => {
  const { w, a, b, key, review } = fixture()
  w.unionLedger = { unions: [], protected: {} }
  w.relations[key] = 0
  review()
  expect(regime(w, a.id, b.id)).toBe('優遇貿易協定')
  review(7)
  expect(regime(w, a.id, b.id)).toBe('優遇貿易協定')
  review()
  expect(regime(w, a.id, b.id)).toBe('自由貿易協定')
  w.relations[key] = -50
  expect(tariff(w, a.id, b.id, 15)).toBe(Infinity)
}, 60000)
