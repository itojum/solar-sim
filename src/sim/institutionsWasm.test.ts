import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { coldWorld } from './index'
import { accounts, institutions } from './institutions'
import { closeInstitutions } from './institutionsWasm'
import { recruit } from './labor'
import { initializeAcademy } from './labs'
import { orbitFixture } from './orbitalFixture'
import { orbitalMetrology } from './orbitalIndustry'
import { connectOrbit } from './orbitalService'

it('closes credit, training and computing across regions in one Zig ledger', () => {
  const w = coldWorld(2026)
  const bases = [w.bases.b0, w.bases.b1]
  for (const b of bases) {
    initializeAcademy(b)
    recruit(b, 1)
    const shop = b.businesses!.浄水施設
    const firm = { ...shop, workers: 1000, reserves: 1e6, profit: 100 }
    b.businesses = {
      金融・保険: { ...firm },
      商業・生活支援: { ...firm },
      教育・職業訓練: { ...firm },
      情報通信: { ...firm },
      医療: { ...firm },
      工場: { ...firm, state: '減産', reserves: 0, capacity: 1e4, losses: 1 },
    }
    b.labor!.unemployed = 1e5
    const f = w.factions[b.ownerId]
    f.tech.automation = 5
    f.tech.medicine = 3
    b.reserves.energy = 450
    b.stock.energy = 100
    b.plant!.stock[2] = 777
    b.plant!.stock[24] = 1
    accounts(b).risk = 0.2
  }
  const other = structuredClone(w)
  const live = testEngine().world!
  for (let month = 0; month < 3; month++) {
    if (month === 2) {
      for (const state of [w, other]) {
        state.bases.b0.businesses!.工場.state = '閉鎖'
        state.bases.b1.businesses!.工場.arrears = 1
      }
    }
    for (const b of bases) institutions(w, b, w.factions[b.ownerId])
    closeInstitutions(live, other, bases.map((b) => other.bases[b.id]))
    expect(other.bases.b0).toEqual(w.bases.b0)
    expect(other.bases.b1).toEqual(w.bases.b1)
    expect(other.chronicle).toEqual(w.chronicle)
    w.day += 90
    other.day += 90
  }
  expect(live.counts[92]).toBe(3)
  expect(bases[0].institutions!.defaults).toBeGreaterThan(0)
  expect(bases[0].institutions!.graduates).toBeGreaterThan(0)
})

it('settles a semiconductor trial once, including operator payments and both grade books', () => {
  const { w, p, d, f } = orbitFixture()
  d.colony = {
    since: w.day - 1,
    modules: 3,
    peak: 30,
    residents: 30,
    expansions: 2,
    contractions: 0,
    idle: 0,
    surplus: 0,
    sales: 0,
    outlay: 0,
    lifts: 1,
    propellant: 0,
    metered: 0,
    lastMargin: 0,
  }
  connectOrbit(p, 30, 3)
  const plant = p.plant!
  plant.stock[21] = 10
  plant.made[21] = 1
  plant.quality = plant.outputGrade = undefined
  plant.price[21] = 25
  p.businesses = {
    半導体工場: {
      state: '稼働',
      rate: 1,
      reserves: 100,
      profit: 5,
      losses: 0,
      reason: '',
    },
  }
  const other = structuredClone(w)
  const live = testEngine().world!
  for (let i = 0; i < 2; i++) {
    institutions(w, p, f)
    orbitalMetrology(w, p)
    closeInstitutions(live, other, [other.bases[p.id]])
  }
  expect(d.colony.trials).toBe(1)
  expect(other.bases[p.id]).toEqual(p)
  expect(other.orbitalDepots).toEqual(w.orbitalDepots)
  expect(other.factions[f.id].budget).toEqual(f.budget)
})
