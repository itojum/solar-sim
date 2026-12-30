import { expect, it } from 'vitest'
import { phases, projects } from '../data/engineering'
import { testEngine } from '../test/wasm'
import { resources } from './core'
import { found } from './economy'
import { newRing } from './frontier'
import { createWorld } from './index'
import { develop } from './projects'
import { prepareProjects, projectBuild } from './projectBuild'
import type { Base, World } from './types'

function yard() {
  const w = createWorld(2026)
  const f = w.factions.f0
  const b = found(w, f, 'colony', 'mars', '開発地点', 10000)
  Object.assign(b.local!.levels, {
    energy: 5,
    shipbuilding: 5,
    terraform: 5,
    life: 5,
  })
  b.businesses = {
    [b.facilities[2].type]: {
      state: '稼働',
      reason: '',
      losses: 0,
      profit: 1,
      rate: 1,
      reserves: 1e6,
    },
    造船所: {
      state: '稼働',
      reason: '',
      losses: 0,
      profit: 1,
      rate: 1,
      reserves: 20,
      workers: 10,
      openings: 10,
    },
  }
  b.facilities[5] = { type: '造船所', level: 2 }
  b.academy!.engineers = 20
  const p = b.plant!
  p.stock.fill(1000)
  p.inputLots = []
  for (const r of resources) {
    b.stock[r] = 1000
    b.reserves[r] = 50
  }
  b.industry = 10
  b.damage = 0
  b.maintenancePaid = 1
  b.externalCapital = 37.5
  b.normalEnergy = 114
  Object.assign(b.grid!, {
    tech: 4,
    material: 1,
    maintenance: 0.95,
    nuclear: 0,
    au: 1.52,
  })
  b.works = undefined
  return { w, b }
}

function check(w: World, sites: Base[]) {
  const expected = structuredClone(sites)
  const events = w.chronicle.length
  for (const b of expected) develop(w, b, w.factions[b.ownerId])
  const history = w.chronicle.splice(events)
  const { rows, post } = projectBuild(w, sites)
  const live = testEngine().world!
  post(
    live
      .ledger(252, rows.length + 4, (d) => {
        d[0] = rows.length
        d[1] = 0
        d.set(rows, 2)
        d.fill(0, 2 + rows.length)
      })
      .subarray(2),
  )
  expect(live.counts[252]).toBe(1)
  expect(w.chronicle.slice(events)).toEqual(history)
  for (const [i, b] of sites.entries()) {
    const before = expected[i]
    expect(b.grid).toStrictEqual(before.grid)
    expect(b.stock).toStrictEqual(before.stock)
    expect(b.plant).toStrictEqual(before.plant)
    expect(b.businesses).toStrictEqual(before.businesses)
    expect(b.works).toStrictEqual(before.works)
    expect(JSON.stringify(b.works)).toBe(JSON.stringify(before.works))
  }
}

it('charges the grid first and posts every project handover and completion in site order', () => {
  const { w, b } = yard()
  const unbuilt = structuredClone(b)
  develop(w, b, w.factions[b.ownerId])
  const sites = phases.map((job, i) => {
    const copy = structuredClone(b)
    copy.id = 'b' + (i + 1000)
    const x = copy.works!
    x.owner = 'f1'
    x.job = job
    x.done = projects[job].months - 0.01
    x.installed = { dome: 1, local: 1, global: 1, orbit: 2, ring: 0, swarm: 0 }
    if (job === 'ring') copy.ring = newRing(500, b.ownerId, 5)
    return copy
  })
  check(w, [unbuilt, ...sites])
  expect(unbuilt.works?.job).toBe('dome')
  for (const b of sites) {
    expect(b.works?.release).toBeGreaterThan(0)
    expect(b.works?.reason).toBe('モジュール供用開始')
  }
  check(w, JSON.parse(JSON.stringify(sites)))
})

it('preserves partial progress during shortages, technical regressions and transfers', () => {
  const { w, b } = yard()
  develop(w, b, w.factions[b.ownerId])
  const sites: Base[] = []
  function add() {
    const copy = structuredClone(b)
    copy.id = 'b' + (sites.length + 1000)
    sites.push(copy)
    return copy
  }
  add().blockade = 'f1'
  add().damage = 0.65
  add().works!.condition = 0.4
  add().academy!.engineers = 0
  add().local!.levels.terraform = 1
  add().plant!.stock[16] = 0
  add().businesses![b.facilities[2].type].reserves = 0
  add().works!.installed.global = 9
  const stopped = add()
  stopped.works!.job = 'orbit'
  stopped.businesses!.造船所.state = '閉鎖'
  add().status = 'abandoned'
  const unattended = add()
  unattended.works = undefined
  unattended.unmanned = true
  check(w, sites)
})

it('発電会社の先行出資後に全請求を順に賄える場合だけ開発結果を採用する', () => {
  const { w, b } = yard()
  const seller = b.businesses![b.facilities[2].type]
  const host = {
    allocate: (n: number) => new Float64Array(n),
  } as unknown as Parameters<typeof prepareProjects>[4]
  function plan() {
    const x = prepareProjects(w, [b], () => true, () => -1, host)!
    // Opening balance 20, two investments and a maintenance payment.
    x.data.set([20, 3, 1, -1, -1, 4], 2)
    const site = 8 + 18
    x.data[site + 45] = x.data[site + 46] = 1
    return x
  }
  const failed = plan()
  seller.reserves = 7
  seller.reinvested = 6
  b.plant!.privateOrders = 5
  const before = structuredClone(b)
  expect(failed.post(b, 0)).toBe(false)
  expect(structuredClone(b)).toStrictEqual(before)
  seller.reserves = 9
  expect(plan().post(b, 0)).toBe(true)
  expect(seller.reserves).toBe(1)
  expect(seller.reinvested).toBe(14)
  expect(b.plant!.privateOrders).toBe(12)
})
