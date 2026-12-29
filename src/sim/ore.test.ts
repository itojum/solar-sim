import { expect, it } from 'vitest'
import { moons } from '../data/moons'
import { createWorld, step } from '.'
import { costBreakdown } from './costing'
import { estimateDeposits } from './migrate'
import {
  digWork,
  mined,
  oreRatio,
  surveyDeposits,
  wearDeposits,
  oreDistrict,
} from './ore'
import { processRecipe, products } from './products'

const land = 1.49e8
const area = (r: number) => 4 * Math.PI * r * r

it('asks the same work of any body dug to the same depth', () => {
  const density = 20
  for (const i of mined) {
    const earth = digWork('earth', i, density * land)
    expect(digWork('mars', i, density * area(3389.5))).toBeCloseTo(earth, 10)
    const r = moons.ganymede.radius
    expect(digWork('ganymede', i, density * area(r))).toBeCloseTo(earth, 10)
  }
  // The same output exhausts a small body sooner.
  expect(oreRatio('phobos', 1, 1e8)).toBeGreaterThan(oreRatio('mars', 1, 1e8))
  expect(digWork('mars', 8, 1e12)).toBe(1)
})

it('starts from the ground of 2026 and gets harder with output', () => {
  const w = createWorld(3)
  for (const i of mined)
    expect(digWork('earth', i, w.extraction!.earth[i])).toBeCloseTo(1, 10)
  const before = w.extraction!.earth[1]
  const cities = Object.values(w.bases).filter((b) => b.kind === 'city')
  // Output can change sharply as mines adjust staffing. Count each closing
  // instead of extrapolating from the third month.
  let output = 0
  for (let month = 0; month < 3; month++) {
    for (let i = 0; i < 30; i++) step(w)
    for (const b of cities) output += b.plant!.made[1]
    expect(w.extraction!.earth[1] - before).toBeCloseTo(output, 4)
  }
  expect(output).toBeGreaterThan(0)
  expect(cities[0].plant!.digging![1]).toBeGreaterThan(1)
})

it('raises inputs and unit cost by the extra work', () => {
  const w = createWorld(3)
  for (let i = 0; i < 30; i++) step(w)
  const b = Object.values(w.bases)[0]
  const f = w.factions[b.ownerId]
  surveyDeposits(w)
  const cost = costBreakdown(b, f, 9)
  // Add the new extraction to this mine's district and to the body total.
  const added = w.extraction!.earth[9] * 9
  w.extraction!.earth[9] += added
  w.oreDistricts!.earth.local[oreDistrict(b)][9] += added
  surveyDeposits(w)
  const work = b.plant!.digging![9]
  expect(work).toBeGreaterThan(1.3)
  expect(processRecipe(b, 9)[0][1]).toBeCloseTo(
    products[9].recipe[0][1] * work,
    10,
  )
  expect(costBreakdown(b, f, 9).energy).toBeGreaterThan(cost.energy * 1.3)
  expect(products[9].recipe[0][1]).toBe(1.8)
})

it('estimates the past of an older save once', () => {
  const w = createWorld(3)
  for (let i = 0; i < 360; i++) step(w)
  const known = w.extraction!.earth[1]
  delete w.extraction
  estimateDeposits(w)
  expect(w.extraction!.earth[1]).toBeGreaterThan(known * 0.97)
  expect(w.extraction!.earth[1]).toBeLessThan(known * 1.03)
  const copy = structuredClone(w.extraction)
  estimateDeposits(w)
  expect(w.extraction).toEqual(copy)
})

it('localizes wear without allocating new reserves on transfer, closure or restore', () => {
  const w = createWorld(3)
  const a = w.bases.b0,
    b = w.bases.b1,
    c = w.bases.b2
  a.weather.lon = 0
  b.weather.lon = 45
  c.weather.lon = 20
  expect(oreDistrict(a)).not.toBe(oreDistrict(b))
  for (const site of Object.values(w.bases)) site.plant?.made.fill(0)
  const old = w.extraction!.earth
  old[1] += 1e9
  const initial = digWork('earth', 1, old[1])
  a.plant!.made[1] = 1e9
  wearDeposits(w)
  const burden = a.plant!.digging![1]
  expect(burden).toBeGreaterThan(initial)
  expect(b.plant!.digging![1]).toBe(initial)
  expect(c.plant!.digging![1]).toBe(burden)
  expect((burden + 7 * initial) / 8).toBeCloseTo(
    digWork('earth', 1, old[1]),
    10,
  )
  a.ownerId = b.ownerId
  a.status = 'abandoned'
  const restored = JSON.parse(JSON.stringify(w))
  wearDeposits(restored)
  expect(restored.bases.b2.plant.digging[1]).toBe(burden)
  expect(restored.extraction.earth).toEqual(old)
  a.status = undefined
  wearDeposits(w)
  expect(a.plant!.digging![1]).toBeGreaterThan(burden)
})
