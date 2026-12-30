import { expect, it, vi } from 'vitest'
import { marketEngine, testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { productionAreas } from './baseIndex'
import { coldWorld, createWorld } from './index'
import { environmentMonth } from './environmentMonth'
import * as monthly from './monthlyEnvironment'
import { wearDeposits } from './ore'
import { climateMonth } from './projects'
import type { Base, World } from './types'

function install(b: Base, release: number) {
  b.works = {
    owner: b.ownerId,
    condition: 1,
    localControl: 0,
    orbitalMW: 0,
    ringSeats: 0,
    installed: { dome: 0, local: 0, global: 1, orbit: 0, ring: 0, swarm: 0 },
    done: 0,
    spent: 0,
    reason: '',
    units: 0,
    transport: 0,
    power: 0,
    metal: 0,
    release,
  }
}

function check(w: World) {
  const copy = structuredClone(w)
  wearDeposits(copy)
  climateMonth(copy)
  const live = testEngine().world!
  const { rows, post } = environmentMonth(w)
  post(
    live
      .ledger(246, 3 + rows.length, (d) => {
        d.set([rows.length, 0, 0])
        d.set(rows, 3)
      })
      .subarray(3),
  )
  expect(live.counts[246]).toBe(1)
  expect(w.extraction).toEqual(copy.extraction)
  expect(w.oreDistricts).toEqual(copy.oreDistricts)
  for (const b of Object.values(w.bases)) {
    const expected = copy.bases[b.id]
    expect(b.plant?.digging).toStrictEqual(expected.plant?.digging)
    expect(b.works?.release).toBe(expected.works?.release)
    expect(JSON.stringify(b.climate)).toBe(JSON.stringify(expected.climate))
  }
}
it('shares the updated survey and decays climate once per body across a save and restart', () => {
  const w = createWorld(2026)
  delete w.extraction
  delete w.oreDistricts
  const { b0: a, b1: b, b2: c, b3: d, b4: e } = w.bases
  for (const base of [a, b, c]) {
    base.kind = 'colony'
    base.bodyId = 'mars'
    base.plant!.made[9] = 1234.56
    base.plant!.digging = undefined
  }
  a.weather.lon = 180
  b.weather.lon = -180
  c.weather.lon = -135
  install(a, 1500.75)
  install(b, 1900)
  install(c, 2222)
  b.blockade = 'f0'
  b.climate = { oxygen: 3, nitrogen: 2, water: 1, warming: 0 }
  c.status = 'abandoned'
  d.bodyId = 'ganymede'
  d.plant!.made[10] = 1e7
  e.kind = 'station'
  e.plant!.digging = undefined
  check(w)
  expect(a.climate).toEqual(b.climate)
  expect(a.climate).not.toBe(b.climate)
  expect(a.plant!.digging).not.toBe(b.plant!.digging)
  expect(a.plant!.digging![9]).toBeGreaterThan(c.plant!.digging![9])
  expect(e.plant!.digging).toBeUndefined()
  expect(b.works!.release).toBe(1900)
  expect(c.works!.release).toBe(2222)
  b.blockade = undefined
  a.status = 'abandoned'
  check(JSON.parse(JSON.stringify(w)))
})

it('月次の採掘量か大気放出が変われば全域の反映を保留し、一致すれば1回だけ反映する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const [a, b] = productionAreas(w).find((sites) => sites.length > 1)!
  install(a, 55)
  a.climate = { oxygen: 1, nitrogen: 2, water: 3, warming: 4 }
  delete w.extraction
  delete w.oreDistricts
  const e = marketEngine()
  const { prepareEnvironment } = monthly
  let posted = false
  const check = vi.spyOn(monthly, 'prepareEnvironment').mockImplementation((world) => {
    const plan = prepareEnvironment(world)
    return {
      ...plan,
      post() {
        const expected = structuredClone(w)
        wearDeposits(expected)
        climateMonth(expected)
        const release = a.works!.release
        a.works!.release = (release ?? 0) + 1
        expect(plan.post()).toBe(false)
        expect(w.extraction).toBeUndefined()
        a.works!.release = release
        const copper = b.plant!.made[9]
        b.plant!.made[9] = copper + 1
        expect(plan.post()).toBe(false)
        expect(w.oreDistricts).toBeUndefined()
        expect(a.works!.release).toBe(release)
        b.plant!.made[9] = copper
        expect(plan.post()).toBe(true)
        expect(plan.post()).toBe(false)
        expect(w.extraction).toEqual(expected.extraction)
        expect(w.oreDistricts).toEqual(expected.oreDistricts)
        for (const site of Object.values(w.bases)) {
          const before = expected.bases[site.id]
          expect(site.plant?.digging).toStrictEqual(before.plant?.digging)
          expect(site.works?.release).toBe(before.works?.release)
          expect(site.climate).toEqual(before.climate)
        }
        posted = true
        return true
      },
    }
  })
  setEngine(e)
  onTestFinished(() => {
    setEngine(undefined)
    check.mockRestore()
  })
  productionMonth(w)
  expect(posted).toBe(true)
  expect(e.production.runs).toBe(1)
})
