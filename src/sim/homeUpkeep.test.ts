import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { homeRepairs, repairHomes } from './building'
import { YEAR } from './core'
import { homeUpkeep } from './homeUpkeep'
import { material } from './materialId'
import type { Base } from './types'

function city() {
  const row = (n: number) => Array<number>(40).fill(n)
  return {
    kind: 'city',
    population: 3100,
    capacity: 4600,
    plant: {
      stock: row(20),
      used: row(5),
      price: row(8),
      salePrice: row(3.75),
      productionCost: row(6),
      privateOrders: 1,
    },
    housing: { condition: 0.8 },
    infrastructure: { worksPaid: 2 },
    vintage: { day: 45 * YEAR, housing: { units: 3100, built: 12 * YEAR } },
    households: {
      groups: [
        { savings: 80, spent: 60 },
        { savings: 130, spent: 30 },
        { savings: 4, spent: 9 },
      ],
    },
  } as unknown as Base
}

function compare(sites: Base[]) {
  const ref = structuredClone(sites)
  const live = testEngine().world!
  const { rows, positions, post } = homeUpkeep(sites)
  const out = live
    .ledger(248, 2 + rows.length, (d) => {
      d.set([rows.length, 0])
      d.set(rows, 2)
    })
    .subarray(2)
  for (const [j, b] of sites.entries()) {
    const indices = positions.get(b)!
    expect(out[indices.due]).toBe(homeRepairs(ref[j]))
    repairHomes(ref[j])
    expect(out[indices.held]).toBe(ref[j].plant?.stock[material] ?? 0)
    expect(out[indices.used]).toBe(ref[j].plant?.used[material] ?? 0)
  }
  post(out)
  expect(sites).toStrictEqual(ref)
  expect(live.counts[248]).toBe(1)
}

it('matches quotes, stock, savings, condition and payment records across cities in one pass', () => {
  const sites = Array.from({ length: 7 }, city)
  const [opening, scarce, dear, savings, full, withoutHomes, noAge] = sites
  opening.openingContracts = true
  scarce.plant!.stock[material] = 0.0132
  dear.plant!.price[material] = 60
  dear.plant!.salePrice![material] = 0
  savings.households!.groups[1].savings = 29
  delete savings.plant!.privateOrders
  delete savings.infrastructure!.worksPaid
  full.housing!.condition = 1
  delete withoutHomes.housing
  delete withoutHomes.infrastructure
  delete noAge.vintage
  noAge.capacity = 2200
  expect(homeUpkeep(sites, true).rows.length).toBeLessThan(
    homeUpkeep(sites).rows.length,
  )
  compare(sites)
})
it('applies city wear exactly once even when no purchases are possible', () => {
  const sites = Array.from({ length: 7 }, city)
  const [blocked, missing, station, noCost, poor, empty, expensive] = sites
  blocked.blockade = 'f1'
  blocked.housing!.condition = 0.6
  delete missing.plant
  station.kind = 'station'
  delete noCost.plant!.productionCost
  delete poor.households
  empty.households!.groups.length = 0
  expensive.openingContracts = true
  expensive.plant!.price[material] = 18
  compare(sites)
})
it('re-reads the available material after construction and preserves unused household savings', () => {
  const b = city()
  const { positions, rows } = homeUpkeep([b], true)
  expect(rows[positions.get(b)!.held]).toBe(20)
  b.plant!.stock[material] = 0
  const before = structuredClone(b.households)
  compare([b])
  expect(b.households).toStrictEqual(before)
})
