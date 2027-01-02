import { knowledgeLink } from './technology'
import { crossBorder } from './migration'
import { expect, it } from 'vitest'
import { coldWorld, relationKey } from './index'
import { openUnionLedger, restoreUnionLedger } from './unionLedger'
import {
  ordinaryTariff,
  regime,
  tariff,
  treatyInfo,
  withTariffBook,
} from './tariff'
import { negotiate } from './treaties'
import { tradeProfiles } from './tradeProfile'

function fixture() {
  const w = coldWorld(2026)
  w.scenario = 'countries'
  w.factions.f0.countryId = 'jp'
  w.factions.f1.countryId = 'vn'
  w.factions.f2.countryId = 'br'
  const key = relationKey('f0', 'f1')
  w.relations[key] = 90
  w.relations[relationKey('f0', 'f2')] = 90
  return { w, key }
}

it('既存25か国セーブには加盟と免税を遡及せず、二国間の優遇を維持する', () => {
  const { w, key } = fixture()
  const side = {
    benefit: 1,
    balance: 0,
    stress: 0,
    share: 0,
    preferred: [15],
    protected: [],
  }
  w.treaties = {
    [key]: {
      level: 1,
      since: w.day,
      periods: 6,
      waitUntil: 0,
      reason: '既存協定',
      sides: { f0: side, f1: side },
    },
  }
  const restored = JSON.parse(JSON.stringify(w))
  restoreUnionLedger(restored)
  expect(restored.unionLedger).toBeUndefined()
  expect(tariff(restored, 'f1', 'f0', 15)).toBe(
    ordinaryTariff(w, w.factions.f0, 15) / 2,
  )
  openUnionLedger(w)
  w.unionLedger!.protected.f0[15] = true
  expect(tariff(w, 'f1', 'f0', 15)).toBe(
    ordinaryTariff(w, w.factions.f0, 15) / 2,
  )
  w.unionLedger!.protected.f0[15] = false
  expect(tariff(w, 'f1', 'f0', 15)).toBe(0)
})

it('日越の重複免税と満了を判定し、別の国からの輸入に優遇を流用しない', () => {
  const { w } = fixture()
  openUnionLedger(w)
  const ledger = w.unionLedger!
  ledger.protected.f0[15] = false
  ledger.unions.find((u) => u.id === 'CPTPP')!.clauses[0].until = w.day + 10
  ledger.unions.find((u) => u.id === 'RCEP')!.members[0].until = w.day + 20
  const ordinary = ordinaryTariff(w, w.factions.f0, 15)
  expect(ordinary).toBeGreaterThan(0)
  for (const day of [0, 10, 20]) {
    if (day) w.day += 10
    const loaded = JSON.parse(JSON.stringify(w))
    restoreUnionLedger(loaded)
    expect(tariff(loaded, 'f1', 'f0', 15)).toBe(day < 20 ? 0 : ordinary)
    withTariffBook(w, () => {
      expect(tariff(w, 'f1', 'f0', 15)).toBe(day < 20 ? 0 : ordinary)
      expect(tariff(w, 'f2', 'f0', 15)).toBe(ordinary)
    })
  }
})

it('四半期の保護品目、緊急関税、制裁、禁輸を維持する', () => {
  const { w, key } = fixture()
  openUnionLedger(w)
  const profiles = tradeProfiles(w)
  profiles.f0.protect[15] = true
  profiles.f1.protect[15] = false
  w.day += 90
  negotiate(w, Object.values(w.factions), profiles)
  expect(regime(w, 'f1', 'f0')).toBe('域内自由貿易')
  expect(treatyInfo(w, 'f1', 'f0', 15)?.treatment).toBe('保護品目')
  expect(tariff(w, 'f1', 'f0', 15)).toBe(ordinaryTariff(w, w.factions.f0, 15))
  w.factions.f1.safeguards = {
    15: {
      rate: 0.08,
      started: w.day,
      until: w.day + 30,
      reapplyAfter: 0,
      baseline: 0,
      recent: 0,
      outputBefore: 0,
      outputNow: 0,
    },
  }
  expect(tariff(w, 'f0', 'f1', 15)).toBe(0.08)
  w.relations[key] = 30
  expect(tariff(w, 'f0', 'f1', 13)).toBe(Infinity)
  w.relations[key] = 14
  expect(regime(w, 'f0', 'f1')).toBe('通常通商')
  w.relations[key] = -30
  expect(tariff(w, 'f0', 'f1', 15)).toBe(0.65)
  w.relations[key] = -50
  expect(tariff(w, 'f0', 'f1', 15)).toBe(Infinity)
})

it('交渉ごとの協定と復元した協定は同じ注文を一度だけ減免する', () => {
  const { w, key } = fixture()
  const side = {
    benefit: 0,
    balance: 0,
    stress: 0,
    share: 0,
    protected: [16],
    preferred: [15],
  }
  const t = {
    level: 1,
    since: w.day,
    periods: 6,
    waitUntil: 0,
    reason: '交渉',
    sides: { f0: side, f1: { ...side, preferred: [16] } },
  }
  const rate = ordinaryTariff(w, w.factions.f0, 15)
  w.treaties = { [key]: t }
  expect(tariff(w, 'f1', 'f0', 15)).toBe(rate / 2)
  expect(tariff(w, 'f0', 'f1', 15)).toBe(ordinaryTariff(w, w.factions.f1, 15))
  w.treaties = { [key]: { ...t, level: 2 } }
  for (const v of [w, JSON.parse(JSON.stringify(w))]) {
    withTariffBook(v, () => {
      expect(tariff(v, 'f1', 'f0', 15)).toBe(0)
      expect(tariff(v, 'f1', 'f0', 16)).toBe(
        ordinaryTariff(v, v.factions.f0, 16),
      )
    })
  }
  w.treaties = { [key]: { ...t, level: 0 } }
  expect(tariff(w, 'f1', 'f0', 15)).toBe(rate)
})

it('共同研究と移住の権利は有効な条項に限り、軍事研究を含めない', () => {
  const { w, key } = fixture()
  const a = w.factions.f0,
    b = w.factions.f1
  a.countryId = 'de'
  b.countryId = 'fr'
  w.relations[key] = 35
  openUnionLedger(w)
  const eu = w.unionLedger!.unions.find((u) => u.id === 'EU')!
  for (const c of eu.clauses) c.until = w.day + 1
  const from = w.bases[a.capitalId],
    to = w.bases[b.capitalId]
  expect(crossBorder(w, from, to, 0)).toBe(1)
  expect(knowledgeLink(w, a, b, '生産')).toBe('共同研究協定')
  expect(knowledgeLink(w, a, b, '軍事')).toBeUndefined()
  w.day++
  expect(crossBorder(w, from, to, 0)).toBeLessThan(1)
  expect(knowledgeLink(w, a, b, '生産')).not.toBe('共同研究協定')
})
