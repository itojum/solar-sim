import { BranchLedger, exportShop } from './branchLedger'
import type { Branch } from './firmBranches'
import type { Business } from './types'
import { dueAgreements, placeOrder } from './agreements'
import { found } from './economy'
import { secede } from './politics'
import { reviewArmament } from './armament'
import { arrivals, resupply } from './logistics'
import { closeBudget } from './budget'
import { closeAccounts } from './accounts'
import { expect, it } from 'vitest'
import { createWorld, coldWorld, relationKey } from './index'
import { openUnionLedger, restoreUnionLedger } from './unionLedger'
import { electorate, type Union } from './unions'
import {
  federate,
  homelands,
  integrationCap,
  reviewUnionPolitics,
} from './unionPolitics'
import { ordinaryTariff } from './tariff'
import type { War, World } from './types'
import { START_DAY, empty } from './core'
import { depart } from './unionSuccession'

function fixture() {
  const w = coldWorld(2026)
  closeAccounts(w)
  closeBudget(w)
  w.scenario = 'countries'
  const ids = ['f0', 'f1', 'f2', 'f3']
  const codes = ['de', 'fr', 'it', 'es']
  for (const [i, id] of ids.entries()) {
    const f = w.factions[id]
    f.countryId = codes[i]
    f.values.autonomy = 10
    f.bilateral = {}
    f.budget!.reserves = f.budget!.spending + 1000
    for (const other of ids)
      if (other !== id) {
        w.relations[relationKey(id, other)] = 90
        f.bilateral[other] = 100
      }
  }
  openUnionLedger(w)
  return { w, ids, eu: w.unionLedger!.unions.find((u) => u.id === 'EU')! }
}

it('地域経路は最も遠い加盟国の平均で決める', () => {
  const ids = ['eg', 'et', 'za']
  for (const [levels, cap] of [
    [[25, 25, 25], 2],
    [[70, 65, 60], 4],
    [[85, 82, 80], 6],
    [[85, 82, 35], 2],
  ] as const)
    expect(
      integrationCap(
        ids,
        () => 90,
        (id) => levels[ids.indexOf(id)],
      ),
    ).toBe(cap)
  expect(integrationCap(ids, () => 100)).toBe(2)
})

it('連合内の加盟と脱退に従って共通対外税率を一度だけ変更する', () => {
  const { w, eu } = fixture()
  const a = w.factions.f0,
    b = w.factions.f1
  a.policy = '自由貿易'
  for (const id of ['f1', 'f2', 'f3']) w.factions[id].policy = '産業保護'
  expect(ordinaryTariff(w, a, 15)).toBe(ordinaryTariff(w, b, 15))
  w.unionLedger!.unions = [depart(eu, w.day, new Set([a.id]))]
  expect(ordinaryTariff(w, a, 15)).toBeLessThan(ordinaryTariff(w, b, 15))
})

it('共同の実績から昇格し、保存復帰直後に重複採決しない', () => {
  const { w, eu } = fixture()
  w.unionLedger!.unions = [eu]
  const full = () => 100
  for (let year = 1; year <= 9; year++) {
    w.day = START_DAY + 360 * year
    reviewUnionPolitics(w, full)
  }
  const restored = JSON.parse(JSON.stringify(w)) as World
  restoreUnionLedger(restored)
  for (const world of [w, restored]) {
    reviewUnionPolitics(world, full)
    expect(world.unionLedger!.politics!.reviews.EU.progress).toBe(90)
    world.day += 360
    reviewUnionPolitics(world, full)
    expect(world.unionLedger!.unions[0].level).toBe(5)
  }
  expect(JSON.stringify(restored.unionLedger)).toBe(
    JSON.stringify(w.unionLedger),
  )
})

it('連邦の主権移管は収支と居住者を一括で引き継ぎ旧国の票を閉じる', () => {
  const { w, eu, ids } = fixture()
  eu.level = 5
  const motion: Union = { ...eu, level: 6 }
  const reserves = ids.reduce((n, id) => n + w.factions[id].budget!.reserves, 0)
  const people = Object.values(w.bases).reduce((n, b) => n + b.population, 0)
  const gdp = ids.reduce((n, id) => n + (w.factions[id].accounts?.gdp ?? 0), 0)
  const debt = ids.reduce((n, id) => n + w.factions[id].budget!.debt, 0)
  expect(federate(w, motion)).toBe(true)
  const heir = w.factions[w.unionLedger!.politics!.federations[0].id]
  expect(homelands(w, heir.id)).toEqual(['欧州'])
  expect(heir.budget!.reserves).toBeCloseTo(reserves, 4)
  expect(heir.budget!.debt).toBeCloseTo(debt, 4)
  expect(heir.accounts?.gdp ?? 0).toBeCloseTo(gdp, 4)
  expect(Object.values(w.bases).reduce((n, b) => n + b.population, 0)).toBe(
    people,
  )
  for (const id of ids) {
    expect(w.factions[id].mergedInto).toBe(heir.id)
    expect(w.factions[id].accounts).toBeUndefined()
    expect(w.factions[id].budget).toBeUndefined()
    expect(Object.values(w.bases).some((b) => b.ownerId === id)).toBe(false)
  }
  expect(electorate(w.unionLedger!.unions[0], w.day)).toEqual([heir.id])
  expect(() => restoreUnionLedger(w)).not.toThrow()
  expect(federate(w, motion)).toBe(false)
})

it('参戦義務の引継ぎに失敗した場合は領土・国庫・乱数を変えない', () => {
  const { w, eu } = fixture()
  eu.level = 5
  w.wars.push({ attacker: 'f1', defender: 'f5' } as War)
  const before = JSON.stringify(w)
  expect(federate(w, { ...eu, level: 6 }, () => false)).toBe(false)
  expect(JSON.stringify(w)).toBe(before)
})

it('全面禁輸でも無償の緊急給水便が出航し、禁輸品は通さない', () => {
  const w = createWorld(2026)
  const source = w.bases.b0
  const dest = Object.values(w.bases).find((b) => b.kind === 'station')!
  dest.ownerId = 'f1'
  w.relations[relationKey(source.ownerId, dest.ownerId)] = -70
  for (const b of Object.values(w.bases))
    if (b !== source && b !== dest) b.blockade = 'f1'
  dest.stock = { ...dest.reserves, water: 0, metal: 0 }
  source.balance.water = source.balance.metal = 100
  resupply(w, dest)
  const ship = Object.values(w.ships).find((s) => s.targetId === dest.id)!
  expect(ship.cargo.water).toBeGreaterThan(0)
  expect(ship.cargo.metal).toBe(0)
  ship.cargo.metal = 1
  w.day = ship.route!.arrive
  arrivals(w)
  expect(dest.stock.water).toBeGreaterThan(0)
  expect(dest.stock.metal).toBe(0)
}, 60000)

it('地域帰属を加盟・再審査の間で共有して、外交審査を通った欧州候補国を加盟させる', () => {
  const { w, eu, ids } = fixture()
  w.unionLedger!.unions = [eu]
  const applicant = w.factions.f4
  applicant.countryId = 'tr'
  applicant.budget!.reserves = applicant.budget!.spending + 1000
  applicant.values.control = 45
  applicant.values.welfare = 65
  applicant.values.trade = 70
  applicant.bilateral = {}
  for (const m of ids) {
    applicant.bilateral[m] = 100
    w.relations[relationKey(m, applicant.id)] = 90
  }
  let visits = 0
  w.day = START_DAY + 360
  reviewUnionPolitics(w, () => {
    visits++
    return 90
  })
  expect(visits).toBe(5)
  expect(electorate(w.unionLedger!.unions[0], w.day)).toContain(applicant.id)
  expect(w.unionLedger!.politics!.recent[0].votes).toHaveLength(4)
})

it('連邦化では有効な供給契約と軌道集積所の持分を承継し、完了履歴は保存する', () => {
  const { w, eu } = fixture()
  const a = w.bases[w.factions.f0.capitalId],
    b = w.bases[w.factions.f1.capitalId]
  b.plant!.used[15] = 100
  const active = placeOrder(w, a, b, 15, 2, 3)!
  active.deposit = 1
  w.agreements!.prior = { ...active, state: '終了', deposit: undefined }
  w.orbitalDepots = {
    [a.id]: {
      ownerId: a.ownerId,
      governorId: a.ownerId,
      builderId: a.id,
      bodyId: a.bodyId,
      ready: w.day,
      capacity: 100,
      stock: empty(),
      rights: {
        policy: 'open',
        shares: { 'state/f0': 50, 'state/f1': 50 },
        escrow: { 'state/f1': 6 },
      },
    },
  }
  eu.level = 5
  expect(federate(w, { ...eu, level: 6 })).toBe(true)
  const heir = w.unionLedger!.politics!.federations[0].id
  dueAgreements(w)
  expect(
    Object.values(w.agreements!).find((a) => a.state !== '終了'),
  ).toMatchObject({
    state: '有効',
    buyer: heir,
    seller: heir,
    deposit: 1,
  })
  expect(w.agreements!.prior.seller).toBe('f0')
  expect(w.orbitalDepots[a.id]).toMatchObject({
    ownerId: heir,
    governorId: heir,
    rights: {
      shares: { ['state/' + heir]: 100 },
      escrow: { ['state/' + heir]: 6 },
    },
  })
})

it('独立では対象港の取引のみを引き継ぐ', () => {
  const { w } = fixture()
  const parent = w.factions.f0
  const home = w.bases[parent.capitalId],
    market = w.bases[w.factions.f1.capitalId]
  const b = found(w, parent, 'colony', 'mars', '分離', 150000)
  Object.assign(b, {
    identity: 90,
    unrest: 75,
    status: 'stable',
    maintenancePaid: 1,
    independence: { owner: parent.id, day: w.day - 30, months: 11 },
  })
  market.plant!.used[15] = 100
  const active = placeOrder(w, b, market, 15, 2, 3)!
  const other = placeOrder(w, home, market, 15, 2, 3)!
  secede(w, b, parent)
  expect(b.ownerId).not.toBe(parent.id)
  expect(active.seller).toBe(b.ownerId)
  expect(other.seller).toBe(parent.id)
})
it('権限委譲に反対した国に限り有力推進国からの圧力を記録する', () => {
  const { w, eu } = fixture()
  w.unionLedger!.unions = [eu]
  w.factions.f3.budget!.reserves = 0
  w.factions.f3.budget!.spending = 120
  w.factions.f0.accounts!.gdp = 1e18
  w.day = START_DAY + 360
  reviewUnionPolitics(w, () => 100)
  reviewArmament(w)
  expect(w.armament!.reviews.f3.f0.threat.reasons).toContainEqual({
    kind: 'autonomy',
    points: 20,
  })
  w.factions.f3.budget!.reserves = 1e18
  w.day += 360
  reviewUnionPolitics(w, () => 100)
  reviewArmament(w)
  expect(w.armament!.reviews.f3.f0.threat.reasons).not.toContainEqual({
    kind: 'autonomy',
    points: 20,
  })
})

it('連邦化をまたいでWorkerの企業台帳の利益を引き継ぎ、次の決算に登録できる', () => {
  const { w, eu } = fixture()
  eu.level = 5
  const base = w.bases[w.factions.f0.capitalId]
  const shop = { profit: 37, losses: 0 } as Business
  ;(base.businesses ??= {}).probe = shop
  const before = new BranchLedger()
  before.record([{ shop } as Branch])
  before.begin()
  expect(shop.profit).toBeUndefined()
  expect(federate(w, { ...eu, level: 6 })).toBe(true)
  const inherited = w.bases[base.id].businesses!.probe
  const after = new BranchLedger()
  after.record([{ shop: inherited } as Branch])
  after.begin()
  expect(exportShop(inherited).profit).toBe(37)
  expect(after.migrated).toBe(1)
})
