import { expect, it } from 'vitest'
import { coldWorld } from './index'
import type { Business, FactoryProject } from './types'
import { capitalWords, prepareCapital } from './monthlyCapital'

function setup() {
  const business = (reserves: number) => ({ reserves, state: '稼働' }) as Business
  const a = business(24), b = business(8)
  const plant = { name: '製鋼所', unbanked: true } as FactoryProject
  const dock = { ...plant, name: '造船所' }
  const w = coldWorld(0)
  const site = w.bases.b0
  site.businesses = { a, b }
  site.factoryProjects = [plant, dock]
  const data = new Float64Array(capitalWords(site))
  const monthly = { allocate: (size: number) => {
    expect(size).toBe(data.length)
    return data
  } } as Parameters<typeof prepareCapital>[2]
  const plan = prepareCapital([site], w.factions[site.ownerId], monthly, () => -1, () => 0)!
  // Two local owners. The second bid uses the remaining 18 and 6 Cr.
  data.set([8, 0, 8, 6, 2], 20)
  data.set([6, 0, 6, 4.5, 1.5], 27)
  return { a, b, site, plant, dock, data, contribute: plan.contribute }
}

it('出資順・融資と全社の手元資金を確認してから各工事への出資を一度だけ引き落とす', () => {
  const { a, b, site, plant, dock, contribute } = setup()
  expect(contribute(site, dock, 6, 0)).toBeUndefined()
  expect(contribute(site, plant, 8, 1)).toBeUndefined()
  b.reserves--
  expect(contribute(site, plant, 8, 0)).toBeUndefined()
  expect(a.reserves).toBe(24)
  expect(a.reinvested).toBeUndefined()
  b.reserves++
  expect(contribute(site, plant, 8, 0)).toBe(8)
  expect(contribute(site, plant, 8, 0)).toBeUndefined()
  expect(contribute(site, dock, 6, 0)).toBe(6)
  expect([a.reserves, b.reserves]).toEqual([13.5, 4.5])
  expect([a.reinvested, b.reinvested]).toEqual([10.5, 3.5])
})

it('出資余力ゼロの見積もりも入金後には使わない', () => {
  const { a, b, site, plant, data, contribute } = setup()
  data[22] = 0
  a.reserves++
  expect(contribute(site, plant, 8, 0)).toBeUndefined()
  expect(b.reserves).toBe(8)
})
