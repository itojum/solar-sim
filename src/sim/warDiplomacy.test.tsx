import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CampaignPanel } from '../ui/CampaignPanel'
import { coldWorld, relationKey } from './index'
import { found } from './economy'
import { declareWar, conflicts } from './politics'
import { arrivals } from './logistics'
import {
  planPassage,
  planStaging,
  separatePeace,
  transferWars,
  reviewPledges,
} from './warDiplomacy'
import { restoreIncidents } from './warIncidents'
import {
  restoreCampaigns,
  attachDeployment,
  participating,
  hostileOn,
} from './warOrders'
import { allowExpedition } from './armistice'
import { tariff } from './tariff'
import type { Union, UnionClause } from './unions'
import type { World } from './types'

function pact(
  id: string,
  ratified: string[],
  name: UnionClause['name'],
  level: Union['level'],
  extra: Partial<UnionClause> = {},
): Union {
  return {
    id,
    name: id,
    level,
    admission: ['協力'],
    members: ratified.map((country) => ({ country, since: 0 })),
    clauses: [
      {
        name,
        required: true,
        since: 0,
        ratified,
        scope: { kind: 'body', body: 'moon', orbit: true },
        ...extra,
      },
    ],
  }
}

function setup() {
  const w = coldWorld(2026)
  w.scenario = 'countries'
  for (const f of Object.values(w.factions))
    f.budget = { reserves: 1e10, balance: 0 } as NonNullable<typeof f.budget>
  restoreIncidents(w)
  const target = found(w, w.factions.f1, 'colony', 'moon', '月面港', 20000)
  const port = found(w, w.factions.f5, 'station', 'moon', '中立港', 1000)
  w.unionLedger = {
    protected: {},
    unions: [
      pact('A', ['f1', 'f2'], '独立・中立保証', 2, { targets: ['f1'] }),
      pact('B', ['f2', 'f3'], '参戦理由を指定した同盟国援助', 3, {
        targets: ['f2'],
        defence: { causes: ['独立保証'] },
      }),
      pact('C', ['f0', 'f4'], '参戦理由を指定した同盟国援助', 3, {
        targets: ['f0'],
        defence: { offensive: true, intervention: true },
      }),
      pact('D', ['f5', 'f6'], '独立・中立保証', 2, {
        targets: ['f5'],
        defence: { guarantee: '中立保証' },
      }),
      pact('E', ['f3', 'f2'], '参戦理由を指定した同盟国援助', 3, {
        targets: ['f3'],
        defence: { causes: ['同盟援助'] },
      }),
    ],
  }
  w.relations[relationKey('f0', 'f4')] = 80
  w.relations[relationKey('f1', 'f4')] = -40
  return { w, target, port }
}
it('実際の先制攻撃から同盟援助、介入審議、中立保証が発動する。進入直前の復元で再現', () => {
  const { w, target, port } = setup()
  declareWar(w, w.factions.f0, [w.bases.b0], target, '航路')
  const war = w.wars[0]
  const ship = w.ships[war.shipId]
  expect(war.campaign!.participants.map((p) => p.country)).toEqual([
    'f0',
    'f1',
    'f2',
    'f3',
    'f4',
  ])
  ship.route!.arrive = ship.route!.depart + 630
  w.factions.f0.values.military = 95
  planStaging(w, ship)
  expect(war.campaign!.orders[0].transit).toMatchObject({
    port: port.id,
    decision: '強行',
  })
  const resumed = JSON.parse(JSON.stringify(w)) as World
  restoreCampaigns(resumed)
  for (const v of [w, resumed]) {
    v.day = v.ships[ship.id].route!.arrive
    arrivals(v)
    const c = v.wars[0].campaign!
    expect(c.participants.map((p) => p.country)).toEqual([
      'f0',
      'f1',
      'f2',
      'f3',
      'f4',
      'f5',
      'f6',
    ])
    expect(c.chain!.entries.at(-1)?.reason).toBe('中立保証')
    expect(v.incidents!.recent.at(-1)).toMatchObject({
      actor: 'f0',
      victim: 'f5',
      points: 20,
    })
    const html = renderToStaticMarkup(<CampaignPanel w={v} />)
    expect(html).toContain('親事件')
    expect(html).toContain('中立保証')
    expect(separatePeace(v, v.wars[0], 'f3')).toBe(true)
    expect(participating(v.wars[0], 'f3')).toBe(false)
    expect(separatePeace(v, v.wars[0], 'f3')).toBe(false)
    expect(v.wars.length).toBe(1)
  }
  expect(resumed.wars).toEqual(w.wars)
  expect(resumed.incidents?.infamy).toEqual(w.incidents?.infamy)
})
it.each([true, false])(
  '軍事通行権 %s の場合、許可と迂回で中立が保たれる',
  (permitted) => {
    const { w, target, port } = setup()
    if (permitted)
      w.unionLedger!.unions.push(
        pact('F', ['f0', 'f5'], '期限付き軍事通行権', 2, {
          until: w.day + 10000,
        }),
      )
    w.unionLedger!.unions[1].clauses[0].defence!.causes = []
    w.unionLedger!.unions[2].clauses[0].defence!.offensive = false
    declareWar(w, w.factions.f0, [w.bases.b0], target, '航路')
    const war = w.wars[0],
      ship = w.ships[war.shipId]
    expect(planPassage(w, ship, port, permitted)).toBe(
      permitted ? '許可' : '迂回',
    )
    w.day = ship.route!.arrive
    arrivals(w)
    expect(war.campaign!.participants.map((p) => p.country)).toEqual([
      'f0',
      'f1',
      'f2',
    ])
    expect(w.incidents!.recent).toHaveLength(1)
  },
)
it('同じ国の複数戦争に別艦を使用し、域外の交易と戦争を保つ', () => {
  const { w, target } = setup()
  const other = found(w, w.factions.f1, 'colony', 'earth', '地上港', 20000)
  declareWar(w, w.factions.f0, [w.bases.b0], target, '月面')
  declareWar(w, w.factions.f7, [w.bases.b7], other, '地球')
  expect(w.wars).toHaveLength(2)
  const [first, second] = w.wars
  expect(first.shipId).not.toBe(second.shipId)
  expect(
    attachDeployment(w, second, first.shipId, first.targetId, '二重派遣'),
  ).toBe(false)
  w.relations[relationKey('f0', 'f1')] = -70
  expect(tariff(w, 'f0', 'f1', 1, 'moon')).toBe(Infinity)
  expect(Number.isFinite(tariff(w, 'f0', 'f1', 1, 'earth'))).toBe(true)
  expect(hostileOn(w, 'f0', 'f3', 'moon')).toBe(true)
  const s = w.ships[first.shipId]
  w.day = s.route!.arrive
  arrivals(w, [s.id])
  s.strength = 100000
  first.siege = 99
  conflicts(w)
  expect(w.wars).toEqual([second])
  restoreCampaigns(w)
})
it('軍事的に相反する統合は変更前に拒み、陣営内なら帰属をまとめて移す', () => {
  const { w, target } = setup()
  declareWar(w, w.factions.f0, [w.bases.b0], target, '月面')
  const before = structuredClone(w.wars)
  expect(transferWars(w, 'f0', 'f3')).toBe(false)
  expect(w.wars).toEqual(before)
  expect(transferWars(w, 'f0', 'f4')).toBe(true)
  restoreCampaigns(w)
  expect(w.wars[0].attacker).toBe('f4')
  expect(w.ships[w.wars[0].shipId].ownerId).toBe('f4')
})
it('友好度に応じた年次の批准と、同一年度の重複防止', () => {
  const { w } = setup()
  const u = pact('R', ['f1', 'f2', 'f3'], '定例会議', 4)
  u.sharedRegion = '欧州'
  w.unionLedger!.unions = [u]
  w.day += 360
  for (const a of ['f1', 'f2', 'f3'])
    for (const b of ['f1', 'f2', 'f3']) w.relations[relationKey(a, b)] = 75
  reviewPledges(w)
  reviewPledges(w)
  expect(u.clauses.map((c) => c.name)).toEqual([
    '定例会議',
    '独立・中立保証',
    '期限付き軍事通行権',
    '参戦理由を指定した同盟国援助',
    '相手を限定しない共同防衛審議',
  ])
})

it('同じ紛争の別天体を再審査して、宣戦禁止を解除しても自動再開しない', () => {
  const { w, target } = setup()
  // New campaigns share a war ID but reserve their own forces and supplies.
  w.unionLedger!.unions = []
  declareWar(w, w.factions.f0, [w.bases.b0], target, '月面')
  const first = w.wars[0]
  const other = found(w, w.factions.f1, 'colony', 'earth', '地上港', 20000)
  const treaty = pact('earth', ['f0', 'f1'], '停戦', 1, {
    scope: { kind: 'body', body: 'earth', orbit: true },
    until: w.day + 360,
  })
  w.unionLedger!.unions.push(treaty)
  declareWar(w, w.factions.f0, [w.bases.b0], other, '地球')
  expect(w.wars).toHaveLength(1)
  w.day += 360
  expect(w.wars).toHaveLength(1)
  declareWar(w, w.factions.f0, [w.bases.b0], other, '地球')
  expect(w.wars).toHaveLength(2)
  expect(w.wars[1].campaign!.conflict).toBe(first.campaign!.id)
  expect(w.wars[1].shipId).not.toBe(first.shipId)
  expect(w.wars[1].supply).toBe(100)
  const s = w.ships[first.shipId]
  w.day = Math.max(w.day, s.route!.arrive)
  arrivals(w, [s.id])
  first.siege = 99
  s.strength = 1e5
  conflicts(w)
  expect(w.wars).toHaveLength(1)
  expect(w.wars[0].targetId).toBe(other.id)
  expect(hostileOn(w, 'f0', 'f1', 'earth')).toBe(true)
  expect(hostileOn(w, 'f0', 'f1', 'moon')).toBe(false)
})
it('事前批准した限定防衛では攻撃者と戦域の一致が必要で、艦隊到着までは封鎖に影響しない', () => {
  const { w, target } = setup()
  w.unionLedger!.unions = [
    pact('def', ['f1', 'f2'], '対象国と戦域を限る共同参戦', 2, {
      targets: ['f0'],
    }),
    pact('wrong', ['f1', 'f3'], '対象国と戦域を限る共同参戦', 2, {
      targets: ['f9'],
    }),
    pact('market', ['f1', 'f4'], '関税撤廃', 2),
    pact('future', ['f1', 'f5'], '独立・中立保証', 2, {
      targets: ['f1'],
      since: w.day + 5,
    }),
  ]
  declareWar(w, w.factions.f0, [w.bases.b0], target, '航路')
  const war = w.wars[0]
  expect(war.campaign!.participants.map((p) => p.country)).toEqual([
    'f0',
    'f1',
    'f2',
  ])
  expect(target.blockade).toBeUndefined()
  expect(w.incidents!.infamy.f2).toBeUndefined()
  const lead = w.ships[war.shipId]
  w.ships.escort = { ...lead, id: 'escort', ownerId: 'f2', originId: 'b2' }
  war.campaign!.orders.push({
    ship: 'escort',
    country: 'f2',
    front: 0,
    support: true,
    supply: 100,
  })
  restoreCampaigns(w)
  w.day = lead.route!.arrive
  arrivals(w, ['escort'])
  expect(target.blockade).toBeUndefined()
  arrivals(w, [lead.id])
  expect(target.blockade).toBe('f0')
  expect(separatePeace(w, war, 'f2')).toBe(true)
  expect(w.ships.escort.returning).toBe(true)
  expect(target.blockade).toBe('f0')
  restoreCampaigns(w)
})

it('軍事志向の強い友好国が第三国介入への援助を別途批准し、侵攻側に加わる', () => {
  const { w } = setup()
  const u = pact('R', ['f0', 'f4'], '定例会議', 3)
  u.sharedRegion = '地球'
  w.unionLedger!.unions = [
    u,
    pact('guar', ['f1', 'f2'], '独立・中立保証', 2, {
      targets: ['f1'],
      scope: { kind: 'all' },
    }),
  ]
  w.factions.f0.values.military = w.factions.f4.values.military = 85
  w.day += 360
  reviewPledges(w)
  expect(u.clauses.some((c) => c.defence?.offensive)).toBe(true)
  declareWar(w, w.factions.f0, [w.bases.b0], w.bases.b1, '地球')
  expect(
    w.wars[0].campaign!.participants.find((p) => p.country === 'f4')?.side,
  ).toBe('attacker')
})
it('国庫を超える出撃は在庫を消費せず、建造と補給費は一度だけ支払う', () => {
  const { w, target } = setup()
  const f = w.factions.f0
  f.budget!.reserves = 0
  const stock = { ...w.bases.b0.stock }
  declareWar(w, f, [w.bases.b0], target, '月')
  expect(w.wars).toHaveLength(0)
  expect(w.bases.b0.stock).toEqual(stock)
  f.budget!.reserves = 1e9
  declareWar(w, f, [w.bases.b0], target, '月')
  expect(f.fleet!.bill).toBeGreaterThan(0)
  expect(f.budget!.reserves).toBeCloseTo(1e9 - f.fleet!.bill)
})
it('常備艦の二重予約・他国の艦への誤った予約を復元時に検出', () => {
  const { w, target } = setup()
  declareWar(w, w.factions.f0, [w.bases.b0], target, '月')
  const mission = w.wars[0].shipId
  const fleet = w.factions.f0.fleet!
  fleet.hulls = [{ mission }, { mission }] as typeof fleet.hulls
  expect(() => restoreCampaigns(w)).toThrow('二重予約')
  fleet.hulls.pop()
  restoreCampaigns(w)
  w.factions.f1.fleet = fleet
  delete w.factions.f0.fleet
  expect(() => restoreCampaigns(w)).toThrow('所属')
})
it('全体講和では実際に交戦した援軍にも同じ戦域の停戦が及ぶ', () => {
  const { w, target } = setup()
  declareWar(w, w.factions.f0, [w.bases.b0], target, '月')
  const war = w.wars[0]
  const lead = w.ships[war.shipId]
  w.ships.escort = { ...lead, id: 'escort', ownerId: 'f2', originId: 'b2' }
  war.campaign!.orders.push({
    ship: 'escort',
    country: 'f2',
    front: 0,
    support: true,
    supply: 100,
  })
  w.day = lead.route!.arrive
  arrivals(w, ['escort', lead.id])
  lead.strength = 1e5
  war.siege = 99
  conflicts(w)
  expect(w.wars).toHaveLength(0)
  expect(allowExpedition(w, 'f0', { ...target, ownerId: 'f2' })).toBe(false)
  expect(allowExpedition(w, 'f0', { ...target, ownerId: 'f3' })).toBe(true)
})
