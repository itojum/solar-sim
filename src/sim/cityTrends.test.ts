import { it, expect } from 'vitest'
import { createWorld } from './index'
import { cityTrends } from './cityTrends'
import { consumerIndex } from './cpi'
import { material } from './materialId'

it('reports current city ownership, recent losses and resident-weighted exposure', () => {
  const w = createWorld(168)
  const a = w.bases.b0,
    b = w.bases.b1
  b.ownerId = a.ownerId
  a.population = 75
  b.population = 25
  for (const site of [a, b]) {
    site.demography!.recent = Array.from({ length: 12 }, () => [
      4, 2, 1, 2, 90, 10,
    ])
    site.labor!.paidWorkers = 5
    site.labor!.payroll = consumerIndex(site)
    site.maintenancePaid = 1
    site.repairs = { due: 5, used: 5 }
    site.plant!.made[material] = 0
  }
  a.damage = 0.65
  b.damage = 0
  b.repairs!.used = 4
  a.plant!.made[material] = 1
  expect(cityTrends([a, b], 10)).toEqual([
    {
      owner: a.ownerId,
      residents: 100,
      naturalChange: -24,
      realPayCr: 200,
      damagedShare: 0.75,
      maintainedShare: 0.75,
      materialCities: 1,
    },
  ])
  a.demography!.recent.pop()
  a.labor!.paidWorkers = 0
  b.status = 'abandoned'
  expect(cityTrends([a, b], 10)[0]).toMatchObject({
    residents: 75,
    naturalChange: null,
    realPayCr: null,
  })
})
