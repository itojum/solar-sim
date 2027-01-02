import { expect, it } from 'vitest'
import { earthCountries } from '../data/earthCountries'
import { unionClauses } from '../data/unionClauses'
import { coldWorld, relationKey } from './index'
import { ordinaryTariff, tariff } from './tariff'
import type { Treaty } from './treaties'
import {
  applicableClauses,
  assessAdmission,
  bilateralUnion,
  createEarthUnions,
  tradeConcessions,
  validateUnions,
  type Application,
  type Union,
} from './unions'

function fixture() {
  const ids = new Map(earthCountries.map((c) => [c.id, c.id]))
  return createEarthUnions(ids, 0)
}
const mars = { body: 'mars', orbit: false }
const europe = { body: 'earth', orbit: false, area: '欧州' } as const

function request(u: Union, country = 'mars'): Application {
  return {
    country,
    homelands:
      earthCountries.find((c) => c.id === country)?.cities.map((c) => c.area) ??
      [],
    approvedDiplomacy: true,
    affordable: true,
    accepted: u.clauses.filter((c) => c.required).map((c) => c.name),
    votes: u.members.map((m) => m.country),
    adoptsCustomsRules: true,
  }
}

it('初期9組織の加盟数・全11分野・国ID変換を照合する', () => {
  const unions = fixture()
  validateUnions(JSON.parse(JSON.stringify(unions)), 0)
  expect(unions.map((u) => u.members.length)).toEqual([
    25, 4, 4, 3, 2, 3, 7, 6, 8,
  ])
  expect(new Set(Object.values(unionClauses).map((c) => c.field)).size).toBe(11)
  expect(
    unions
      .filter((u) => u.members.some((m) => m.country === 'id'))
      .map((u) => u.id),
  ).toEqual(['UN', 'ASEAN', 'RCEP', 'BRICS'])
  const reduced = createEarthUnions(
    new Map([
      ['us', 'f0'],
      ['de', 'f1'],
    ]),
    0,
  )
  expect(reduced).toHaveLength(1)
  expect(reduced[0].members.map((m) => m.country)).toEqual(['f0', 'f1'])
  expect(fixture()).toEqual(unions)
})

it('国連は非加盟の申請国と重複票を除いて17票で可決し、発効前に効力を与えない', () => {
  const unions = fixture()
  const un = unions[0]
  const app = request(un)
  app.votes = [...app.votes.slice(0, 16), 'mars', 'us']
  expect(assessAdmission(unions, 'UN', 10, app)).toMatchObject({
    yes: 16,
    required: 17,
    admitted: undefined,
  })
  app.votes.push(un.members[16].country)
  const result = assessAdmission(unions, 'UN', 10, app)
  expect(result.admitted?.members).toHaveLength(26)
  expect(un.members).toHaveLength(25)
  expect(
    applicableClauses(result.admitted!, 9, 'mars', 'de', mars),
  ).toHaveLength(0)
  expect(
    applicableClauses(result.admitted!, 10, 'mars', 'de', mars).map(
      (c) => c.name,
    ),
  ).toContain('停戦協議')
})

it('EU加盟は欧州の本国、全会一致、必須条項の批准と権限競合を個別に判定する', () => {
  const unions = fixture()
  const eu = unions[1]
  const app = request(eu, 'tr')
  expect(assessAdmission(unions, 'EU', 0, request(eu)).reasons).toContain(
    '本国地域が対象外',
  )
  expect(
    assessAdmission(unions, 'EU', 0, { ...app, votes: app.votes.slice(1) })
      .reasons,
  ).toContain('賛成票不足')
  expect(
    assessAdmission(unions, 'EU', 0, { ...app, accepted: [] }).reasons,
  ).toContain('未批准 基本価値の尊重')
  expect(assessAdmission(unions, 'EU', 0, app).admitted?.members).toHaveLength(
    5,
  )
  expect(
    assessAdmission(unions, 'EU', 0, {
      ...request(eu, 'br'),
      homelands: ['欧州'],
    }).reasons,
  ).toContain('委譲先の競合 対外通商:br')
})

it('欧州の地表・地球軌道と火星を区別し、経済協定の段階だけで軍事条項を適用しない', () => {
  const [un, eu] = fixture()
  const peace = '全面戦争禁止と局地戦の審議'
  for (const site of [
    europe,
    { body: 'earth', orbit: true },
    { body: 'earth', orbit: false, memberHomeland: true },
  ])
    expect(
      applicableClauses(eu, 0, 'de', 'fr', site).map((c) => c.name),
    ).toContain(peace)
  expect(
    applicableClauses(eu, 0, 'de', 'fr', mars).map((c) => c.name),
  ).not.toContain(peace)
  expect(
    applicableClauses(un, 0, 'de', 'fr', mars).map((c) => c.name),
  ).toContain('停戦協議')
  const rcep = fixture().find((u) => u.id === 'RCEP')!
  rcep.level = 4
  expect(
    applicableClauses(rcep, 0, 'jp', 'vn', mars).map((c) => c.name),
  ).toEqual(['関税撤廃'])
})

it('任意の火星停戦は批准した2国の10日目から99日目に限る', () => {
  const [u] = fixture()
  u.clauses = [
    {
      name: '停戦',
      required: false,
      ratified: ['de', 'fr'],
      since: 10,
      until: 100,
      scope: { kind: 'body', body: 'mars', orbit: true },
    },
  ]
  for (const day of [9, 10, 99, 100]) {
    expect(applicableClauses(u, day, 'de', 'fr', mars).length).toBe(
      day >= 10 && day < 100 ? 1 : 0,
    )
    expect(applicableClauses(u, day, 'de', 'fr', europe)).toHaveLength(0)
    expect(applicableClauses(u, day, 'de', 'it', mars)).toHaveLength(0)
  }
  u.clauses[0].required = true
  expect(() => validateUnions([u], 10)).toThrow('批准')
  u.clauses[0].required = false
  u.clauses[0].name = '統合司令部'
  expect(() => validateUnions([u], 10)).toThrow('段階')
})

it('RCEPとCPTPPの片方が失効しても日越の自由貿易は続く', () => {
  const unions = fixture()
  const [rcep, cptpp] = unions.filter(
    (u) => u.id === 'RCEP' || u.id === 'CPTPP',
  )
  rcep.clauses[0].until = 20
  cptpp.members.find((m) => m.country === 'jp')!.until = 10
  const factor = (day: number) =>
    tradeConcessions(unions, day, 'vn', 'jp', mars)
  for (const day of [0, 10, 20]) {
    expect(factor(day)(8, false)).toBe(day === 20 ? 1 : 0)
    expect(factor(day)(8, true)).toBe(1)
  }
})

it('二国間の3段階を変換し、保護・優遇品目の関税を既存計算と照合する', () => {
  const w = coldWorld(2026)
  const a = w.factions.f0,
    b = w.factions.f1
  const key = relationKey(a.id, b.id)
  w.relations[key] = 95
  const side = {
    benefit: 0,
    balance: 0,
    stress: 0,
    share: 0,
    protected: [16],
    preferred: [15],
  }
  for (const level of [1, 2, 3]) {
    if (level === 3) {
      a.customsPartner = b.id
      b.customsPartner = a.id
    }
    const treaty: Treaty = {
      level,
      since: w.day - 100,
      periods: 12,
      reason: '試験',
      waitUntil: 0,
      sides: { f0: side, f1: side },
    }
    w.treaties = { [key]: treaty }
    const u = bilateralUnion(key, a.id, b.id, treaty)!
    expect(u.clauses[0].since).toBe(w.day - 100)
    const factor = tradeConcessions(
      [u, { ...u, id: 'second' }],
      w.day,
      a.id,
      b.id,
      europe,
    )
    for (const item of [15, 16])
      expect(ordinaryTariff(w, b, item) * factor(item, false)).toBe(
        tariff(w, a.id, b.id, item),
      )
  }
})
