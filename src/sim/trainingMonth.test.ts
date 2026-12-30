import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { createWorld, START_DAY, step } from './index'
import { accumulateTraining } from './labor'
import { rations } from './materialId'
import { reviewNow } from './rotation'
import { trainingMonth } from './trainingMonth'

it('reviews ordinary and distressed sites together, including pantry stock on the threshold', () => {
  const w = createWorld(2026)
  w.day = START_DAY + 390
  const station = Object.values(w.bases).find((b) => b.kind === 'station')!
  const sites = Array.from({ length: 12 }, (_, i) => {
    const b = structuredClone(w.bases.b0)
    b.id = 'b' + i
    b.founded = w.day - 360
    b.damage = 0
    b.cycles = { ...station.cycles!, oxygenCoverage: 0.95 }
    b.stock.energy = b.stock.water = 22
    b.stock.food = 0
    b.plant!.stock[rations] = 22
    b.reserves.energy = b.reserves.food = b.reserves.water = 100
    return b
  })
  sites[0].occupations = undefined
  sites[1].damage = 0.25
  sites[2].blockade = 'f1'
  sites[3].founded++
  sites[4].stock.water = 21
  sites[6].cycles!.oxygenCoverage = 0.94
  sites[7].kind = 'colony'
  sites[7].status = 'settling'
  sites[8].plant!.stock[rations] = 21
  sites[9].stock.energy = 21
  sites[10].unmanned = true
  sites[10].plant!.stock[rations] = 0
  const live = testEngine().world!
  const reviewed = trainingMonth(live, w, sites, 6)
  expect([...reviewed].map((b) => b.id)).toEqual(
    sites.filter((b) => reviewNow(b, w.day, 6)).map((b) => b.id),
  )
  expect(reviewed.has(sites[0])).toBe(false)
  expect(reviewed.has(sites[10])).toBe(false)
  expect(live.counts[242]).toBe(1)
})

it('trains all sites in one call per month, including imported courses and a large quarterly job list', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  b.occupations!.coursePlaces = 0.125
  b.academy!.retraining = 0.25
  b.labor!.unemployed = 2000
  const courses = b.serviceMarket!['教育・職業訓練']
  Object.assign(courses, {
    served: 20000,
    remoteIn: 10000,
    quality: 1.5,
    importedTraining: 5000,
  })
  const shop = b.businesses!.医療
  Object.assign(shop, {
    state: '稼働',
    delinquent: 0,
    workers: 0,
    openings: 10,
  })
  b.equipment!.医療.levels.medicine = 5
  for (let i = 0; i < 700; i++)
    b.businesses!['工場' + i] = { ...shop, openings: 2, manualShift: true }
  const other = structuredClone(b)
  other.id = 'b100'
  other.labor!.unemployed = 0
  const sites = [b, other]
  const ref = structuredClone(sites)
  const live = testEngine().world!
  for (let month = 1; month <= 3; month++) {
    w.day = START_DAY + 30 * month
    for (const site of ref) accumulateTraining(site, month === 3)
    trainingMonth(live, w, sites, 3)
    for (const [i, site] of sites.entries()) {
      expect(site.occupations).toEqual(ref[i].occupations)
      expect(site.academy).toEqual(ref[i].academy)
      expect(site.labor).toEqual(ref[i].labor)
    }
  }
  expect(b.occupations!.graduates).toBe(33)
  expect(b.academy!.retraining).toBe(0.375)
  expect(other.occupations!.coursePlaces).toBe(0)
  expect(live.counts[242]).toBe(3)
  expect(live.counts[69]).toBe(0)
})
