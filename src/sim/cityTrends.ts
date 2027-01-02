import { consumerIndex } from './cpi'
import { material } from './materialId'
import type { Base } from './types'

// Offline report only. Group by current ownership, as in the country panel.
export function cityTrends(homes: Base[], usdPerCr: number) {
  const countries = new Map<string, Base[]>()
  for (const b of homes) {
    if (b.kind !== 'city' || b.population <= 0 || b.status === 'abandoned')
      continue
    const cities = countries.get(b.ownerId) ?? []
    cities.push(b)
    countries.set(b.ownerId, cities)
  }
  return Array.from(countries, ([owner, cities]) => {
    let population = 0,
      births = 0,
      deaths = 0,
      workers = 0,
      pay = 0
    let damaged = 0,
      maintained = 0,
      makers = 0,
      complete = true
    for (const b of cities) {
      population += b.population
      const rows = b.demography?.recent
      if (rows?.length !== 12) complete = false
      else
        for (const [born, ordinary, war, shortage] of rows) {
          births += born
          deaths += ordinary + war + shortage
        }
      const l = b.labor
      if (l) {
        workers += l.paidWorkers ?? l.employed
        pay += (l.payroll * 100) / consumerIndex(b)
      }
      if (b.damage >= 0.65) damaged += b.population
      if (
        (b.maintenancePaid ?? 1) >= 1 &&
        (!b.repairs || b.repairs.used >= b.repairs.due)
      )
        maintained += b.population
      if ((b.plant?.made[material] ?? 0) > 0) makers++
    }
    return {
      owner,
      residents: Math.round(population),
      naturalChange: complete ? births - deaths : null,
      realPayCr: workers > 0 ? (pay * usdPerCr) / workers : null,
      damagedShare: damaged / population,
      maintainedShare: maintained / population,
      materialCities: makers,
    }
  })
}
