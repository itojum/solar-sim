import { expect, it } from 'vitest'
import { exportWorld } from './worldSnapshot'
import {
  PopulationColumns,
  exportPopulation,
  exportOccupations,
} from './populationColumns'
import { occupationSnapshot, closeOccupations } from './occupations'
import { boardPension, earnYears } from './pension'
import type { Base, Ship, World } from './types'

function settlement(id: string) {
  const vector = (n: number) => Array.from({ length: n }, (_, i) => i / 2)
  return {
    id,
    ownerId: 'f0',
    bodyId: 'earth',
    population: 100,
    businesses: {},
    labor: { force: 40, employed: 20, unemployed: 20 },
    demography: {
      adult: 0.3,
      mature: 0.2,
      elder: 0.1,
      ages: vector(21),
      hazards: vector(21),
      workYears: vector(21),
    },
    occupations: {
      employed: vector(12),
      vacancies: vector(12),
      seeking: vector(12),
      wages: vector(12),
      mismatch: vector(12),
      education: vector(6),
      publicPay: 0,
      defenseShare: 0,
      secondary: 0.5,
      primary: 0.25,
    },
  } as unknown as Base
}

it('keeps a stable site view across new pages, record replacement and legacy saves', () => {
  const store = new PopulationColumns()
  const base = settlement('b1')
  const d = base.demography!,
    o = base.occupations!
  const saved = JSON.stringify(base)
  store.bind(base)
  expect(JSON.stringify(exportPopulation(base))).toBe(saved)
  const ages = d.ages as Float64Array
  const jobs = o.employed as Float64Array
  expect(ages).toBeInstanceOf(Float64Array)
  expect(jobs).toBeInstanceOf(Float64Array)
  const second = settlement('b2')
  store.bind(second)
  const next = second.demography!.ages as Float64Array
  expect(next.buffer).toBe(ages.buffer)
  expect(next.byteOffset - ages.byteOffset).toBe(21 * 8)
  ages[7] = 0.01
  jobs[2] = 23
  for (let i = 0; i < 70; i++) store.bind(settlement('c' + i))
  store.bind(base)
  expect(d.ages).toBe(ages)
  expect(o.employed).toBe(jobs)
  expect(ages[7]).toBe(0.01)
  expect(next[7]).toBe(3.5)
  const restored = JSON.parse(saved) as Base
  delete restored.demography!.workYears
  base.demography = restored.demography
  store.bind(base)
  expect('workYears' in base.demography!).toBe(false)
  expect(base.demography!.ages![7]).toBe(3.5)
  expect(ages[7]).toBe(0.01)
  expect(exportOccupations(o)!.employed).toBeInstanceOf(Array)
})

it('updates cohorts and jobs in place and detaches history, manifests and saves', () => {
  const store = new PopulationColumns()
  const base = settlement('b0')
  const world = { bases: { b0: base }, factions: {} } as unknown as World
  store.bind(base)
  const d = base.demography!,
    o = base.occupations!
  const years = d.workYears!,
    education = o.education,
    jobs = o.employed
  const history = occupationSnapshot(world)
  const ship = { passengers: 1 } as Ship
  boardPension(base, ship)
  const copy = exportWorld(world).bases.b0
  earnYears(base, d)
  closeOccupations(base)
  expect(d.workYears).toBe(years)
  expect(o.education).toBe(education)
  expect(o.employed).toBe(jobs)
  expect(jobs[5]).toBe(0)
  expect(history.b0[5]).toBe(2.5)
  expect(copy.occupations!.employed).toEqual(history.b0)
  expect(years[7]).toBeGreaterThan(3.5)
  expect(ship.pensionYears!.years).toBeInstanceOf(Array)
  expect(ship.pensionYears!.years[7]).toBe(3.5)
  expect(copy.demography!.workYears![7]).toBe(3.5)
})
