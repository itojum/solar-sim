import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { IncidentReport } from '../ui/IncidentReport'
import { coldWorld, relationKey } from './index'
import { found } from './economy'
import { declareWar } from './politics'
import {
  recordWarIncident,
  restoreIncidents,
  reviewSuspensions,
} from './warIncidents'
import { infamyAt } from './diplomaticIncidents'
import { openUnionLedger } from './unionLedger'
import { interestRegions, recordRegionalTrade } from './interestRegions'
import { beginTradePeriod } from './dutyPolicy'
import { regime, tariff, ordinaryTariff } from './tariff'
import { YEAR } from './core'
import { layOutWorld } from './shapes'

function scenario() {
  const w = coldWorld(2026)
  w.scenario = 'countries'
  for (const f of Object.values(w.factions))
    f.budget = { reserves: 1e10, balance: 0 } as NonNullable<typeof f.budget>
  w.factions.f0.countryId = 'jp'
  w.factions.f1.countryId = 'vn'
  w.factions.f2.countryId = 'au'
  w.factions.f3.countryId = 'br'
  openUnionLedger(w)
  restoreIncidents(w)
  const target = found(w, w.factions.f1, 'colony', 'moon', '月面港', 20000)
  w.relations[relationKey('f0', 'f1')] = 0
  return { w, target }
}

it('実際の遠征成功時だけ加点し、旧セーブへの遡及や再送時の重複がない', () => {
  const { w, target } = scenario()
  const a = w.factions.f0
  declareWar(w, a, [], target, '却下')
  expect(w.incidents!.recent).toHaveLength(0)
  declareWar(w, a, [w.bases.b0], target, '月面の競合')
  expect(w.wars).toHaveLength(1)
  expect(w.incidents!.recent).toHaveLength(1)
  expect(w.relations[relationKey('f1', 'f0')]).toBe(-30)
  const loaded = JSON.parse(JSON.stringify(w))
  layOutWorld(loaded)
  restoreIncidents(loaded)
  recordWarIncident(loaded, loaded.wars[0])
  expect(loaded.incidents).toEqual(w.incidents)
  expect(infamyAt(loaded.incidents, 'f0', loaded.day + 10 * YEAR)).toBeCloseTo(
    5,
  )
  const html = renderToStaticMarkup(<IncidentReport w={loaded} id="f1" />)
  expect(html).toContain('月')
  expect(html).toContain('-30.0')
  delete loaded.incidents
  const before = { ...loaded.relations }
  restoreIncidents(loaded)
  expect(loaded.relations).toEqual(before)
  expect(loaded.incidents.recent).toEqual([])
})

it('同じ攻撃の停戦違反を一度だけ処理し、事前批准国と制裁賛成多数の優遇停止を反映する', () => {
  const { w, target } = scenario()
  const un = w.unionLedger!.unions[0]
  const truce = {
    name: '停戦' as const,
    required: false,
    since: w.day,
    scope: { kind: 'body' as const, body: 'moon', orbit: true },
    ratified: ['f0', 'f1'],
  }
  un.clauses.push(truce, { ...truce, name: '不可侵' })
  const rcep = w.unionLedger!.unions.find((u) => u.id === 'RCEP')!
  rcep.clauses.push({
    ...truce,
    name: '独立・中立保証',
    ratified: ['f1', 'f2'],
    targets: ['f1'],
  })
  w.incidents!.infamy.f0 = { day: w.day, value: 40 }
  const key = relationKey('f2', 'f0')
  w.relations[key] = 90
  w.relations[relationKey('f3', 'f1')] = 60
  w.unionLedger!.protected.f2[15] = false
  expect(regime(w, 'f0', 'f2')).toBe('域内自由貿易')
  // 確定済みの違反を入力。平時の宣戦禁止判定とは独立に検証する。
  const war = {
    attacker: 'f0',
    defender: 'f1',
    targetId: target.id,
    started: w.day,
    shipId: 's1',
    cause: '停戦違反',
    supply: 100,
    siege: 0,
    prewarDamage: 0,
  }
  w.wars.push(war)
  recordWarIncident(w, war)
  const event = w.incidents!.recent[0]
  expect(event).toMatchObject({ points: 30, before: 40, after: 70 })
  expect(event.votes[0].adopted).toBe(true)
  expect(w.relations[key]).toBe(69)
  expect(regime(w, 'f0', 'f2')).toBe('通商優遇停止')
  expect(tariff(w, 'f0', 'f2', 15)).toBe(ordinaryTariff(w, w.factions.f2, 15))
  expect(tariff(w, 'f0', 'f1', 15)).toBe(Infinity)
  w.day += 360
  reviewSuspensions(w)
  expect(w.incidents!.reviews).toHaveLength(1)
  expect(regime(w, 'f0', 'f2')).toBe('通商優遇停止')
  w.wars.length = 0
  w.day += 360
  reviewSuspensions(w)
  expect(w.incidents!.reviews).toHaveLength(0)
  expect(regime(w, 'f0', 'f2')).toBe('域内自由貿易')
})

it('実在都市の地域と貿易額の下限を分け、地上の関心は別大陸へ広げない', () => {
  const { w, target } = scenario()
  w.bases.b0.cityId = 'tr-ankara'
  const tokyo = { ...w.bases.b0, cityId: 'jp-tokyo' }
  w.day += 30
  const rows = beginTradePeriod(w)!
  recordRegionalTrade(rows.f0, target, 10)
  recordRegionalTrade(rows.f0, tokyo, 90)
  w.factions.f0.tradeWindow = [rows.f0]
  const index = interestRegions(w, 'f0')
  expect(index.get('西アジア')?.get('f0')?.score).toBe(100)
  expect(index.get('moon')?.get('f0')?.score).toBe(50)
  recordRegionalTrade(rows.f0, tokyo, 1)
  expect(interestRegions(w).get('moon')?.has('f0')).toBe(false)
})
