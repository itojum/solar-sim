import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { academyClose } from './academyClose'
import { createWorld } from './index'
import { settleAcademy } from './labs'
import { initKnowledge } from './technology'
import type { Base, Business } from './types'

function campus(b: Base) {
  const employer: Business = {
    state: '稼働',
    reason: '',
    reserves: 25,
    rate: 1,
    losses: 1,
    profit: 2,
    workers: 300,
    jobs: 350,
    payroll: 12.5,
    newHire: true,
  }
  b.businesses = {
    研究所: { ...employer, trainedLimit: 180, hours: 32, specialists: 250 },
    大学: { ...employer, jobs: 220 },
    採掘場: { ...employer, specialists: 1200 },
    製鋼所: { ...employer, specialists: 1200 },
  }
  Object.assign(b.academy!, {
    force: 30000,
    engineers: 2400,
    skilled: 9000,
    scientists: 650,
    active: true,
    allowance: 5000,
    training: 0.75,
    scienceSeats: 0.9,
    engineeringSeats: 0.4,
  })
  Object.assign(b.labor!, {
    employed: 25000,
    paidWorkers: 22000,
    force: 30000,
    payroll: 2500,
    unemployment: 0.1,
    staffingGapRate: 0.07,
  })
  const p = b.plant!
  b.damage = 0
  p.stock[2] = b.stock.energy = 500
  p.stock[24] = 800
  p.price[2] = 0.72
  p.price[24] = 5
  return b
}
it('shares one closing ledger across operating, damaged and dormant campuses, respecting prior energy consumption', () => {
  const w = createWorld(2026)
  const first = campus(w.bases.b0)
  const sites = [first]
  function another() {
    const b = structuredClone(first)
    b.id = 'b' + sites.length
    sites.push(b)
    return b
  }
  const blackout = another()
  delete blackout.academy!.professionalStudy
  delete blackout.academy!.apprenticeship
  const damaged = another()
  damaged.damage = 0.55
  damaged.plant!.stock[24] = 0.001
  another().academy!.allowance = 20
  another().academy!.active = false
  another().labor = undefined
  const vacant = another()
  vacant.businesses!.研究所.jobs = 0
  vacant.businesses!.大学.jobs = 0
  const legacy = another()
  delete legacy.businesses!.大学.jobs
  delete legacy.businesses!.研究所.trainedLimit
  initKnowledge(w.factions[first.ownerId]).count.automation = 25
  const { rows, positions, post } = academyClose(w, sites)
  const energy = positions.get(blackout)!
  const p = blackout.plant!
  rows[energy.energy] = p.stock[2] = 0
  rows[energy.used] = p.used[2] = 505
  rows[energy.inputs] = p.inputs[2] = 501
  const copy = structuredClone(sites)
  for (const b of copy) settleAcademy(b, 25)
  const live = testEngine().world!
  post(
    live
      .ledger(249, 2 + rows.length, (d) => {
        d.set([rows.length, 0])
        d.set(rows, 2)
      })
      .subarray(2),
  )
  expect(live.counts[249]).toBe(1)
  expect(blackout.academy!.power).toBe(0)
  expect(blackout.businesses!.採掘場.specialists).toBeLessThan(1200)
  expect(first.academy!.scientists).toBeGreaterThan(650)
  for (const [index, b] of sites.entries()) {
    const other = copy[index]
    expect(b.academy).toStrictEqual(other.academy)
    expect(JSON.stringify(b.academy)).toBe(JSON.stringify(other.academy))
    expect(b.businesses).toStrictEqual(other.businesses)
    expect(b.stock).toEqual(other.stock)
    expect(b.plant!.stock).toEqual(other.plant!.stock)
    expect(b.plant!.inputs).toEqual(other.plant!.inputs)
    expect(b.plant!.used).toEqual(other.plant!.used)
  }
})
