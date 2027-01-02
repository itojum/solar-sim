import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { coldWorld, createWorld, step } from './index'
import { empty, relationKey } from './core'
import { restoreIncidents } from './warIncidents'
import { earthRegions, interestRegions } from './interestRegions'
import { applyDiplomaticIncident, infamyAt } from './diplomaticIncidents'
import { layOutWorld } from './shapes'
import { openArmament, reviewArmament } from './armament'
import { organize, aggressionVote } from './counterUnion'
import { eligibleParties, validateUnions } from './unions'
import {
  inventory,
  canDeploy,
  canBase,
  ratifyArms,
  armsReview,
  confirmRefusal,
} from './armControl'
import { Armament } from '../ui/Armament'
import {
  orderWarship,
  maintainFleet,
  recoverStanding,
  dispatchStanding,
} from './standingFleet'
import { forces } from './occupationCatalog'
import { readyDay } from './missionYard'
import { yardCapacity } from './shipyard'
import type { World } from './types'

function fixture() {
  const w = coldWorld(2026)
  w.scenario = 'countries'
  w.unionLedger = { unions: [], protected: {} }
  w.armament = openArmament(w.day)
  restoreIncidents(w)
  for (const f of Object.values(w.factions)) delete f.budget
  return w
}

function arm(w: World, id: string, strength: number) {
  const f = w.factions[id]
  f.fleet ??= { hulls: [], retired: 0, bill: 0 }
  f.fleet.hulls.push({
    strength,
    state: '現役',
    port: f.capitalId,
    ready: w.day,
    crew: 30,
    next: w.day + 30,
    estimate: 2,
    missed: 0,
    upkeep: empty(),
  })
  return f.fleet.hulls.at(-1)!
}

function advance(w: World, months = 1) {
  for (let i = 0; i < months; i++) {
    w.day += 30
    reviewArmament(w)
  }
}

it('軍備を前期末と前年同期で照合し、重複しない事前批准援軍で68→60→40になる', () => {
  const w = fixture()
  const enemy = arm(w, 'f0', 100)
  arm(w, 'f1', 100)
  arm(w, 'f2', 100)
  advance(w, 12)
  enemy.strength = 150
  advance(w, 4)
  const rating = () => w.armament!.reviews.f1.f0
  expect(rating().threat.score).toBeCloseTo(68)
  expect(rating().policy.reinforcing).toBe(true)
  const a = organize(w, '侵略', 'earth', 'f0', ['f1', 'f2'], w.day)!
  expect(a.defence).toBe(true)
  expect(
    organize(w, '侵略', 'earth', 'f0', ['f1', 'f2'], w.day),
  ).toBeUndefined()
  organize(w, '軍拡', 'earth', 'f0', ['f1', 'f2'], w.day, true)
  advance(w)
  expect(rating().threat.score).toBeCloseTo(60)
  const loaded = JSON.parse(JSON.stringify(w))
  layOutWorld(loaded)
  advance(loaded, 12)
  advance(w, 12)
  expect(rating().threat.score).toBeCloseTo(40)
  expect(loaded.armament).toEqual(w.armament)
  expect(infamyAt(w.incidents!, 'f0', w.day)).toBe(0)
  expect(renderToStaticMarkup(<Armament w={w} country="f1" />)).toContain(
    '限定共同防衛',
  )
})

it('侵略と輸入依存の対抗条項を分け、満了時に既存の通商を残す', () => {
  const w = fixture()
  expect(aggressionVote(70, 100, -20, false, 5)).toBe(67)
  expect(aggressionVote(70, 50, -20, false, 25)).toBe(27)
  const trade = {
    id: 'trade',
    level: 2 as const,
    name: 'trade',
    admission: [],
    members: ['f1', 'f2'].map((country) => ({ country, since: w.day })),
    clauses: [
      {
        name: '関税撤廃' as const,
        required: true,
        since: w.day,
        ratified: ['f1', 'f2'],
        scope: { kind: 'all' as const },
      },
    ],
  }
  w.unionLedger!.unions.push(trade)
  const economic = organize(w, '輸入依存', 'earth', 'f0', ['f1', 'f2'], w.day)!
  expect(economic.union).toBe('trade')
  expect(economic.defence).toBe(false)
  expect(trade.clauses.some((c) => c.name.includes('参戦'))).toBe(false)
  const attack = organize(w, '侵略', 'mars', 'f0', ['f1', 'f2'], w.day)!
  expect(attack.defence).toBe(true)
  validateUnions(w.unionLedger!.unions, w.day)
  advance(w, 36)
  expect(w.armament!.counters).toHaveLength(1)
  advance(w, 36)
  expect(w.armament!.counters).toHaveLength(0)
  expect(trade.clauses).toHaveLength(1)
  expect(eligibleParties(trade, trade.clauses[0], w.day)).toEqual(['f1', 'f2'])
})

it('予備役を含む保有限度を着工前に適用し、退役後のみ相互軍縮を達成する', () => {
  const w = fixture()
  arm(w, 'f0', 80)
  arm(w, 'f0', 20).state = '予備役'
  const a = ratifyArms(w, ['f0', 'f1'], 3, 'mars')!
  const mars = { ...w.bases.b0, bodyId: 'mars' }
  expect(canDeploy(w, 'f0', mars, 0)).toBe(false)
  expect(canBase(w, 'f0', mars)).toBe(false)
  expect(canDeploy(w, 'f0', w.bases.b0, 1)).toBe(false)
  expect(inventory(w, 'f0').strength).toBe(100)
  w.day += 90
  a.filings = {
    f0: { day: w.day, report: { ...inventory(w, 'f0'), strength: 80 } },
  }
  armsReview(w)
  expect(a.inspection).toBe(w.day)
  expect(a.dispute.f0).toBe(w.day)
  expect(confirmRefusal(w, a, 'f0')?.points).toBe(5)
  expect(confirmRefusal(w, a, 'f0')).toBeUndefined()
  expect(infamyAt(w.incidents!, 'f0', w.day)).toBe(5)
  w.day = a.deadline
  armsReview(w)
  expect(a.limits.f0).toBe(80)
  expect(a.reports.f0.strength).toBe(80)
  expect(w.factions.f0.fleet!.retired).toBe(1)
  expect(a.dispute.f0).toBeUndefined()
  w.day = a.until
  expect(canDeploy(w, 'f0', mars, 5)).toBe(true)
})

it('一隻を二重派遣せず、前払い期間は再請求せず、帰還後は損耗を反映する', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  const port = Object.values(w.bases).find(
    (p) =>
      p.ownerId === f.id &&
      (p.shipOrders?.length ?? 0) < yardCapacity(p, w.day) &&
      readyDay(w, p, f, 'warship', true),
  )!
  f.budget!.balance = f.budget!.reserves = 1e10
  port.occupations!.employed[forces] = 1000
  expect(orderWarship(w, port, 10)).toBe('発注済み')
  const h = f.fleet!.hulls[0]
  w.day = h.ready
  maintainFleet(w, f)
  const target = w.bases[w.factions.f1.capitalId]
  const s = dispatchStanding(w, f, target, '共同防衛')!
  expect(s.strength).toBe(10)
  expect(inventory(w, f.id).strength).toBe(10)
  expect(dispatchStanding(w, f, target, '別戦争')).toBeUndefined()
  const paid = f.fleet!.bill
  w.day += 30
  maintainFleet(w, f)
  expect(f.fleet!.bill).toBe(paid)
  s.targetId = port.id
  s.strength = 8
  recoverStanding(w, s)
  delete w.ships[s.id]
  expect(h.strength).toBe(8)
  expect(h.mission).toBeUndefined()
}, 60000)

it('同じ相手への食料依存から共同調達を協議し、軍備を増やさない', () => {
  const w = fixture()
  for (const id of ['f1', 'f2']) {
    const f = w.factions[id]
    for (const b of Object.values(w.bases))
      if (b.ownerId === id) b.stock.food = 0
    f.tradeWindow = Array.from({ length: 12 }, (_, i) => ({
      day: w.day - 30 * (11 - i),
      balance: 0,
      gdp: 1,
      incoming: [0, 0, 0, 100],
      used: [0, 0, 0, 100],
      made: [0, 0, 0, 0],
      volumes: { f0: { 3: 80 }, f3: { 3: 20 } },
    }))
  }
  advance(w)
  const r = w.armament!.reviews.f1.f0
  expect(r.dependence).toBeCloseTo(0.8)
  expect(r.threat.score).toBeCloseTo(64)
  expect(w.armament!.counters).toMatchObject([
    { purpose: '輸入依存', defence: false, target: 'f0' },
  ])
  advance(w, 4)
  expect(w.armament!.reviews.f1.f0.policy.reinforcing).toBe(false)
  expect(w.armament!.decisions).toEqual({})
})

it('先制攻撃の被害国と利害国が対象を限定して共同防衛を事前批准する', () => {
  const w = fixture()
  for (const id of ['f1', 'f2'])
    w.bases[w.factions[id].capitalId].bodyId = 'mars'
  w.incidents!.infamy.f0 = { day: w.day, value: 40 }
  const report = applyDiplomaticIncident(
    w.incidents!,
    w.relations,
    interestRegions(w),
    earthRegions,
    {
      actionId: 'incident',
      day: w.day,
      actor: 'f0',
      victim: 'f1',
      regions: ['mars'],
      guarantors: [],
      clauses: [],
      violations: [{ kind: 'ceasefire', agreement: 'old', theatre: 'mars' }],
    },
  )!
  w.incidents!.recent.push({ ...report, votes: [] })
  w.relations[relationKey('f0', 'f2')] = -20
  advance(w)
  const coalition = w.unionLedger!.unions[0]
  expect(coalition.level).toBe(2)
  expect(coalition.clauses).toMatchObject([
    {
      name: '対象国と戦域を限る共同参戦',
      targets: ['f0'],
      ratified: ['f1', 'f2'],
      scope: { kind: 'body', body: 'mars' },
    },
  ])
  expect(w.armament!.counters[0].since).toBeGreaterThan(report.day)
  advance(w, 12)
  expect(w.armament!.counters).toHaveLength(1)
})

it('前期配備への警戒が3期続くまで待ち、船台が空いた国が自動発注する', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  const port = Object.values(w.bases).find(
    (p) =>
      p.ownerId === f.id &&
      (p.shipOrders?.length ?? 0) < yardCapacity(p, w.day) &&
      readyDay(w, p, f, 'warship', true),
  )!
  f.budget!.balance = f.budget!.reserves = 1e10
  port.occupations!.employed[forces] = 1000
  for (const owner of Object.values(w.factions)) {
    delete owner.tradeWindow
    if (owner !== f) delete owner.budget
  }
  w.armament = openArmament(w.day)
  arm(w, 'f1', 100)
  advance(w, 3)
  expect(w.armament.reviews.f0.f1.policy.high).toBe(2)
  expect(f.fleet).toBeUndefined()
  advance(w)
  expect(w.armament.reviews.f0.f1.policy.high).toBe(3)
  expect(w.armament.decisions.f0.result).toBe('発注済み')
  expect(f.fleet!.hulls).toHaveLength(1)
  expect(w.armament.history.at(-1)!.total.earth.f0).toBeUndefined()
  reviewArmament(w)
  expect(f.fleet!.hulls).toHaveLength(1)
}, 60000)
it('新設の経済対抗連合ではLv.2の共同備蓄をまだ批准しない', () => {
  const w = fixture()
  const pact = organize(w, '輸入依存', 'earth', 'f0', ['f1', 'f2'], w.day)!
  const u = w.unionLedger!.unions.find(u => u.id === pact.union)!
  expect(u.level).toBe(1)
  expect(u.clauses.map(c => c.name)).toEqual(['緊急供給', '最低購入量'])
  validateUnions(w.unionLedger!.unions, w.day)
})
