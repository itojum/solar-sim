import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { surfaceStores } from './region'
import { RegionalBooks, withRegionalBooks } from './regionalBooks'
import { distributeProduction, openDistrict } from './regionalProduction'
import { exportWorld } from './worldSnapshot'
import { regionalCapacity } from './products'

it('uses one site by product table from opening to production and allocation', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  const sites = [a, b]
  a.plant!.inputs[7] = 4
  b.plant!.inputs[7] = 3
  a.plant!.target[7] = 12
  b.plant!.target[7] = 8
  const before = JSON.stringify(w)
  withRegionalBooks(new RegionalBooks(), () => {
    const d = openDistrict(sites, w)
    const table = d.production!
    const { columns } = table
    const p = d.market.plant!
    expect(columns.inputs.length).toBe(3 * 40)
    expect(columns.inputs[7]).toBe(4)
    expect(columns.inputs[40 + 7]).toBe(3)
    expect(columns.inputs[80 + 7]).toBe(7)
    expect(columns.target[80 + 7]).toBe(20)
    expect(p.used).toBe(table.rows[2].used)
    expect(a.plant!.target).toBe(table.rows[0].target)
    expect(JSON.stringify(exportWorld(w))).toBe(before)
    regionalCapacity(d, w.factions[a.ownerId])
    expect(d.capacity.some((n) => n > 0)).toBe(true)
    expect(d.capacity.buffer).toBe(columns.inputs.buffer)
    expect(d.output[1].buffer).toBe(columns.capacity.buffer)
    expect(Array.from(d.capacity)).toEqual(
      Array.from(columns.capacity.subarray(80)),
    )
    d.capacity[15] = 10
    d.output[0][15] = 0.25
    d.output[1][15] = 0.75
    p.inputLots = [15, 7, 8]
    p.made[15] = 8
    p.available![15] = 20
    p.forecast![15] = 12
    distributeProduction(d)
    expect(p.made).toBe(table.rows[2].made)
    expect(a.plant!.made).toBe(table.rows[0].made)
    expect(columns.made[15]).toBe(2)
    expect(columns.made[40 + 15]).toBe(6)
    expect(columns.inputs[7]).toBe(2)
    expect(columns.inputs[40 + 7]).toBe(6)
    expect(columns.available[15]).toBe(5)
    expect(columns.available[40 + 15]).toBe(15)
    expect(columns.forecast[15] + columns.forecast[40 + 15]).toBeCloseTo(12)
    const saved = exportWorld(w)
    expect(Array.isArray(saved.bases[a.id].plant!.inputs)).toBe(true)
    expect(Array.isArray(saved.bases[a.id].plant!.made)).toBe(true)
    a.plant!.made[15] += 1
    expect(saved.bases[a.id].plant!.made[15]).toBe(2)
    a.plant!.inputs[7] += 3
    expect(saved.bases[a.id].plant!.inputs[7]).toBe(2)
    const next = openDistrict(sites, w)
    expect(next.production).toBe(table)
    expect(next.market.plant!.made[15]).toBe(9)
    expect(next.capacity[15]).toBe(0)
    expect(next.output[1][15]).toBe(0)
    expect(next.market.plant!.inputs[7]).toBe(11)
  })
})

it('rebinds by site on reordering, departure and reload without changing ordinary TS', () => {
  const w = coldWorld(2026)
  const [a, b, c] = surfaceStores(w, 'f0', 'earth')
  const sites = [a, b, c]
  expect(openDistrict(sites, w).production).toBeUndefined()
  withRegionalBooks(new RegionalBooks(), () => {
    const first = openDistrict(sites, w)
    a.plant!.used[9] = 23
    b.plant!.used[9] = 17
    c.plant!.used[9] = 11
    const next = openDistrict([c, a], w)
    expect(next.production).not.toBe(first.production)
    expect(next.production!.columns.used[9]).toBe(11)
    expect(next.production!.columns.used[49]).toBe(23)
    expect(next.market.plant!.used[9]).toBe(34)
    expect(b.plant!.used[9]).toBe(17)
    const resumed = structuredClone(exportWorld(w))
    const again = openDistrict(
      sites.map((x) => resumed.bases[x.id]),
      resumed,
    )
    expect(again.market.plant!.used[9]).toBe(51)
    expect(again.production!.columns.used.buffer).not.toBe(
      first.production!.columns.used.buffer,
    )
  })
})

it('rebinds a replaced demand series and clears only regional totals', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  withRegionalBooks(new RegionalBooks(), () => {
    const first = openDistrict([a, b], w)
    const { rows } = first.production!
    const plant = a.plant!
    const inputs = plant.inputs
    inputs[12] = 5
    plant.useTrend = Array(40).fill(3)
    b.plant!.useTrend = Array(40).fill(4)
    first.market.plant!.useTrend!.fill(100)
    const next = openDistrict([a, b], w)
    expect(next).toBe(first)
    expect(plant.inputs).toBe(inputs)
    expect(inputs[12]).toBe(5)
    expect(plant.useTrend).toBe(rows[0].useTrend)
    expect(next.market.plant!.useTrend![12]).toBe(7)
    expect(openDistrict([a, b], w).market.plant!.useTrend![12]).toBe(7)
  })
})

it('skips zero shares but still divides inputs by population without regional capacity', () => {
  const w = coldWorld(2026)
  const [a, b] = surfaceStores(w, 'f0', 'earth')
  withRegionalBooks(new RegionalBooks(), () => {
    const d = openDistrict([a, b], w)
    const p = d.market.plant!
    d.capacity[15] = 10
    d.output[1][15] = 1
    d.powerRatio[15] = 1
    p.inputLots = [15, 2, 3, 15, 7, 4, 16, 7, 9]
    const energy = a.plant!.inputs[2]
    distributeProduction(d)
    expect(a.plant!.inputs[2]).toBe(energy)
    expect(a.plant!.inputs[7]).toBe(9 * (a.population / d.market.population))
    expect(b.plant!.inputs[7]).toBe(
      4 + 9 * (b.population / d.market.population),
    )
  })
})

it('overwrites all five opening totals in site order after a series disappears', () => {
  const w = coldWorld(2026)
  const sites = surfaceStores(w, 'f0', 'earth').slice(0, 3)
  expect(sites).toHaveLength(3)
  const fields = ['made', 'used', 'target', 'inputs', 'useTrend'] as const
  withRegionalBooks(new RegionalBooks(), () => {
    for (const [j, site] of sites.entries()) {
      for (const field of fields)
        site.plant![field] = Array(40).fill([1e16, 1, 1][j])
    }
    const first = openDistrict(sites, w)
    for (const field of fields) {
      const row = first.market.plant![field]!
      expect(Array.from(row)).toEqual(Array(40).fill(1e16))
      row.fill(NaN)
      sites[0].plant![field]!.fill(2)
    }
    sites[0].plant!.useTrend = undefined
    const next = openDistrict(sites, w)
    expect(next).toBe(first)
    for (const field of fields)
      expect(Array.from(next.market.plant![field]!)).toEqual(
        Array(40).fill(field === 'useTrend' ? 2 : 4),
      )
  })
})

it('keeps inventory, prices and costs in the site rows across openings and saves', () => {
  const w = coldWorld(2026)
  const sites = surfaceStores(w, 'f0', 'earth').slice(0, 2)
  const plant = sites[0].plant!
  const fields = [
    'stock', 'price', 'unitCost', 'productionCost', 'productionFreight',
    'embeddedFreight', 'stockFreight', 'freight',
  ] as const
  for (const key of fields) plant[key] = Array(40).fill(1.25)
  withRegionalBooks(new RegionalBooks(), () => {
    const d = openDistrict(sites, w)
    const { rows, columns } = d.production!
    for (const key of fields) {
      expect(plant[key]).toBe(rows[0][key])
      expect(d.market.plant![key]).toBe(rows[2][key])
      columns[key][15] = 8.75
      expect(plant[key]![15]).toBe(8.75)
    }
    const snapshot = exportWorld(w)
    const saved = snapshot.bases[sites[0].id].plant!
    for (const key of fields) {
      expect(Array.isArray(saved[key])).toBe(true)
      plant[key]![15] = 9
      expect(saved[key]![15]).toBe(8.75)
    }
    plant.price = Array(40).fill(2)
    expect(openDistrict(sites, w)).toBe(d)
    expect(plant.price).toBe(rows[0].price)
    expect(columns.price[15]).toBe(2)
    expect(columns.stock[15]).toBe(9)
  })
})

it('keeps sales, grades and export orders in the same product page through reordering and saving', () => {
  const w = coldWorld(2026)
  const sites = surfaceStores(w, 'f0', 'earth').slice(0, 2)
  const q = sites[0].plant!
  const fields = [
    'openingStock', 'quality', 'outputGrade', 'inputGrade', 'salePrice',
    'spoiled', 'inquiries', 'netback', 'afloat',
  ] as const
  for (const key of fields) q[key] = Array(40).fill(1.25)
  withRegionalBooks(new RegionalBooks(), () => {
    const { rows, columns } = openDistrict(sites, w).production!
    for (const key of fields) {
      expect(q[key]).toBe(rows[0][key])
      columns[key][7] = 4.5
      expect(q[key]![7]).toBe(4.5)
    }
    const saved = exportWorld(w).bases[sites[0].id].plant!
    const next = openDistrict([...sites].reverse(), w).production!
    for (const key of fields) {
      expect(q[key]).toBe(next.rows[1][key])
      expect(next.columns[key][47]).toBe(4.5)
      next.columns[key][47]++
      expect(Array.isArray(saved[key])).toBe(true)
      expect(saved[key]![7]).toBe(4.5)
    }
  })
})

it('resets totals and skips an optional series removed between openings', () => {
  const w = coldWorld(2026)
  const sites = surfaceStores(w, 'f0', 'earth').slice(0, 2)
  const a = sites[0].plant!, b = sites[1].plant!
  a.useTrend = Array(40).fill(1.25)
  b.useTrend = Array(40).fill(0.25)
  a.inputs[7] = 0.375
  b.inputs[7] = 1.5
  withRegionalBooks(new RegionalBooks(), () => {
    const total = openDistrict(sites, w).market.plant!
    expect(total.useTrend![7]).toBe(1.5)
    expect(total.inputs[7]).toBe(1.875)
    a.useTrend = undefined
    openDistrict(sites, w)
    expect(total.useTrend![7]).toBe(0.25)
    expect(total.inputs[7]).toBe(1.875)
    expect(a.useTrend).toBeUndefined()
  })
})
