import { position } from '../orbit/kepler'
import { expect, it } from 'vitest'
import { createWorld } from './index'
import { found, refresh, economy } from './economy'
import { bufferFlow, dispatchGrid, irradiance, rejection } from './grid'
import { develop, climateMonth } from './projects'
import { dailyLoad } from './industry'
import { resources } from './core'

it('uses inverse square irradiance and net radiative flux', () => {
  expect(irradiance(2, 0.41)).toBeCloseTo(irradiance(1, 0.41) / 4)
  expect(irradiance(1, -0.1)).toBe(0)
  expect(rejection(100, 320, 0.85, 320)).toBe(0)
  expect(rejection(100, 400, 0.8, 100)).toBeCloseTo(0.1156756, 4)
})
it('limits charge by both MW and MWh and loses energy on each exchange', () => {
  const battery = {
    inputMW: 10,
    outputMW: 4,
    capacity: 3,
    charge: 0,
    efficiency: 0.8,
  }
  expect(bufferFlow(battery, 8, 0.25)).toBe(-2.5)
  expect(battery.charge).toBe(2)
  expect(bufferFlow(battery, 8, 1)).toBeCloseTo(-1.25)
  expect(bufferFlow(battery, 8, 1)).toBeCloseTo(0)
  expect(bufferFlow(battery, -8, 0.25)).toBe(1)
  expect(bufferFlow(battery, -8, 1)).toBeCloseTo(1.4)
  expect(battery.charge).toBeCloseTo(0)
})

function lab() {
  const w = createWorld(126),
    f = w.factions.f0
  f.tech.terraform = f.tech.energy = f.tech.shipbuilding = 5
  const b = found(w, f, 'colony', 'mars', '試験拠点', 10000)
  // Mature fixture with trained staff and commissioned local equipment.
  Object.assign(b.local!.levels, f.tech)
  for (const x of Object.values(b.equipment!)) Object.assign(x.levels, f.tech)
  b.academy!.engineers = 120
  b.businesses = {
    太陽光パネル群: {
      state: '稼働',
      reason: '',
      losses: 0,
      profit: 2,
      rate: 1,
      reserves: 1e6,
    },
  }
  b.plant!.stock.fill(100)
  for (let i = 0; i < 5; i++)
    b.stock[resources[i]] = b.plant!.stock[i] = b.reserves[resources[i]]
  refresh(b, f)
  return { b, w, f }
}
it('sheds refinery load when heat rejection fails even with full stores', () => {
  const { b, w, f } = lab()
  // A full warehouse alone no longer schedules metal refining.
  b.plant!.forecast![1] = 30
  refresh(b, f)
  expect(b.industrialInputs!.energy).toBeGreaterThan(0)
  b.grid!.area = 0
  dispatchGrid(b, w.day + 1)
  expect(b.grid!.thermal).toBe(0)
  expect(b.grid!.curtailed).toBeGreaterThan(0)
  expect(dailyLoad(b)).toBe(0)
  expect(b.normalEnergy + b.energyDelta).toBeCloseTo(0)
})
it('draws fusion feed only from local water, and records it in input accounts', () => {
  const { b, w } = lab()
  b.grid!.au = 9
  b.grid!.lastDistance = w.day
  economy(b, w.day + 1)
  expect(b.grid!.feed).toBeGreaterThan(0)
  expect(b.meter!.inputs[0]).toBeGreaterThanOrEqual(b.grid!.feed)
  expect(b.stock.water).toBeGreaterThanOrEqual(0)
})
it('keeps work on transfer, suspends on unpaid inputs, degrades and resumes without a second charge', () => {
  const { b, w, f } = lab()
  develop(w, b, f)
  const x = b.works!
  expect(x.job).toBe('dome')
  const paid = x.spent,
    months = x.done
  expect(paid).toBeGreaterThan(0)
  expect(x.localControl).toBe(0)
  const shop = b.businesses!.太陽光パネル群
  shop.reserves = 0
  develop(w, b, f)
  expect(x.done).toBe(months)
  expect(x.spent).toBe(paid)
  shop.reserves = 1e5
  for (let i = 0; i < 12; i++) develop(w, b, f)
  expect(x.installed.dome).toBe(1)
  expect(x.localControl).toBeGreaterThan(0)
  const operating = x.localControl
  b.blockade = 'f2'
  b.ownerId = 'f1'
  develop(w, b, w.factions.f1)
  expect(x.owner).toBe('f1')
  expect(x.localControl).toBeLessThan(operating)
  expect(x.installed.dome).toBe(1)
})
it('spreads only delivered climate inputs across a body and loses atmosphere when supply stops', () => {
  const { b, w, f } = lab()
  const second = found(w, f, 'colony', 'mars', '別の拠点', 10000)
  develop(w, b, f)
  b.works!.installed.global = 1
  const start = b.stock.water
  develop(w, b, f)
  climateMonth(w)
  expect(b.stock.water).toBeLessThan(start)
  expect(b.climate).toEqual(second.climate)
  const oxygen = b.climate!.oxygen
  expect(oxygen).toBeGreaterThan(0)
  expect(oxygen).toBeLessThan(0.0001)
  b.blockade = 'f2'
  climateMonth(w)
  expect(second.climate!.oxygen).toBeLessThan(oxygen)
})

it('respects fuel stock and the eclipse cycle on an airless moon', () => {
  const w = createWorld(2048),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '夜間試験', 10000)
  b.stock.fuel = 0
  const g = b.grid!
  let min = Infinity,
    max = 0
  for (let i = 0; i < 32; i++) {
    economy(b, ++w.day)
    min = Math.min(min, g.solar)
    max = Math.max(max, g.solar)
  }
  expect(min).toBe(0)
  expect(max).toBeGreaterThan(0)
  expect(g.eclipse).toBeGreaterThan(0)
})
it('supplies a partially built swarm, saving and resuming just the uncompleted section', () => {
  const { w, b, f } = lab()
  b.facilities.push({ type: '造船所', level: 2 })
  develop(w, b, f)
  const x = b.works!
  x.installed.orbit = 2
  x.installed.swarm = 1
  x.job = 'swarm'
  x.done = 359
  b.plant!.stock[23] = 0
  develop(w, b, f)
  expect(x.done).toBe(359)
  expect(x.installed.swarm).toBe(1)
  const output = x.orbitalMW
  expect(output).toBeGreaterThan(0)
  const copy = JSON.parse(JSON.stringify(b)) as typeof b
  copy.plant!.stock[23] = 2
  develop(w, copy, f)
  expect(copy.works!.installed.swarm).toBe(2)
  expect(copy.works!.done).toBe(0)
  develop(w, copy, f)
  expect(copy.works!.orbitalMW).toBeGreaterThan(output)
})

it('meters only connected works, even when their current value added is negative', () => {
  const { b, w, f } = lab()
  const p = b.plant!
  b.grid!.tech = b.grid!.material = 1
  b.damage = 1
  develop(w, b, f)
  const x = b.works!
  x.installed.orbit = 2
  x.units = 100
  x.condition = 0.8
  const before = { ...b.stock }
  const cash = b.businesses!.太陽光パネル群.reserves
  p.inputs.fill(0)
  p.used.fill(0)
  p.made.fill(0)
  p.inputLots = []
  develop(w, b, f)
  expect(x.condition).toBeCloseTo(0.796)
  expect(x.orbitalMW).toBe(0)
  expect(b.stock).toEqual(before)
  expect(p.inputLots).toEqual([])
  expect(b.businesses!.太陽光パネル群.reserves).toBe(cash)
  b.damage = 0.5
  develop(w, b, f)
  expect(x.condition).toBeCloseTo(0.8)
  const inputs = [0, 0.16, 0.6, 0, 0.02]
  let net = 0
  for (const [i, r] of resources.entries()) {
    expect(before[r] - b.stock[r]).toBeCloseTo(inputs[i])
    expect(p.stock[i]).toBe(b.stock[r])
    expect(p.inputs[i]).toBeCloseTo(inputs[i])
    expect(p.used[i]).toBeCloseTo(inputs[i])
    net += (p.made[i] - p.inputs[i]) * p.price[i]
  }
  expect(net).toBeLessThan(0)
  expect(p.inputLots).toEqual([2, 1, 0.16, 2, 2, 0.6, 2, 4, 0.02])
})

it('samples the exact planetary distance for shared dates and restored saves', () => {
  const { b } = lab()
  for (const day of [120, 120, 360, 120]) {
    const site = structuredClone(b)
    site.grid!.lastDistance = day - 30
    dispatchGrid(site, day)
    const [x, y, z] = position('mars', day)
    expect(site.grid!.au).toBe(Math.sqrt(x * x + y * y + z * z))
  }
})
