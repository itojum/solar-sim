import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { reclaimMonth } from './reclaimMonth'
import { reclaimDurables } from './scrap'
import type { Base } from './types'

function colony() {
  const row = (v: number) => Array<number>(40).fill(v)
  return {
    population: 5000,
    kind: 'colony',
    stock: { energy: 1000, metal: 88.825 },
    reserves: { energy: 1000, metal: 100 },
    households: { retiredGoods: 100 },
    equipment: { 電子部品工場: { levels: { navigation: 3 } } },
    businesses: {
      電子部品工場: {
        state: '稼働',
        workers: 40,
        trainedLimit: 30,
        rate: 0.9,
        strike: 0.15,
        wage: 0.3,
      },
    },
    plant: {
      price: row(10),
      stock: row(5.123),
      made: row(4),
      available: row(8),
      target: row(100),
      used: row(1.25),
      inputs: row(0.75),
      unitCost: row(0.84),
      stockFreight: row(0.04),
      embeddedFreight: row(0.5),
      quality: row(1.07),
      productionCost: row(1),
      productionFreight: row(0),
      halted: Array(40).fill(false),
      deliveries: [null, { share: 0.6, net: 0.2 }, null, null, null],
      inputLots: [24, 2, 4],
    },
  } as unknown as Base
}

function compare(sites: Base[]) {
  const expected = structuredClone(sites)
  for (const b of expected) reclaimDurables(b)
  const live = testEngine().world!
  const { rows, positions, post } = reclaimMonth(sites)
  const data = live
    .ledger(249, 2 + rows.length, (d) => {
      d.set([0, rows.length])
      d.set(rows, 2)
    })
    .subarray(2)
  for (const [j, b] of sites.entries()) {
    const pos = positions.get(b)
    if (!pos) continue
    const p = expected[j].plant!
    expect(data[pos.energy]).toBe(p.stock[2])
    expect(data[pos.used]).toBe(p.used[2])
    expect(data[pos.inputs]).toBe(p.inputs[2])
  }
  post(data)
  expect(live.counts[249]).toBe(1)
  expect(sites).toStrictEqual(expected)
  expect(JSON.stringify(sites)).toBe(JSON.stringify(expected))
  expect(reclaimMonth(sites).rows).toEqual([])
}

it('reclaims copper, resin and metal while preserving the old cost, freight and quality mixes', () => {
  const sites = Array.from({ length: 6 }, colony)
  const [regular, power, labor, resin, copper, city] = sites
  power.stock.energy = 451
  labor.businesses!.電子部品工場.trainedLimit = 0.1
  resin.plant!.stock[9] = 100
  copper.plant!.stock[18] = 100
  city.kind = 'city'
  compare(sites)
  expect(regular.plant!.inputLots?.filter((_, j) => j % 3 === 0)).toEqual([
    24, 9, 18, 1,
  ])
})
it('only initializes missing ledgers when the first domestic lot arrives', () => {
  const sites = Array.from({ length: 4 }, colony)
  for (const b of sites) {
    const p = b.plant!
    delete p.quality
    delete p.unitCost
    delete p.embeddedFreight
    delete p.productionCost
    delete p.productionFreight
    delete p.inputLots
    p.price[2] = 0.5
  }
  sites[0].plant!.price[2] = 0
  delete sites[1].plant!.stockFreight
  sites[2].stock.energy = 99
  delete sites[3].plant!.deliveries
  compare(sites)
})
it('clears retired goods even when there is no plant and respects eligibility and shutdowns', () => {
  const sites = Array.from({ length: 9 }, colony)
  const [
    unmanned,
    missing,
    abandoned,
    untrained,
    closed,
    arrears,
    loss,
    empty,
    absent,
  ] = sites
  unmanned.unmanned = true
  delete missing.plant
  abandoned.status = 'abandoned'
  delete untrained.equipment
  closed.businesses!.電子部品工場.state = '休止'
  arrears.businesses!.電子部品工場.arrears = 1
  loss.plant!.unitCost![2] = 12
  empty.households!.retiredGoods = 0
  delete absent.households
  compare(sites)
})
