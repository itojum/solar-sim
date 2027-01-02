import { expect, it } from 'vitest'
import { initialCultures, initialCultureShares } from '../data/cultures'
import { earthCountries } from '../data/earthCountries'
import {
  createCultureTree,
  cultureDistance,
  initialCulturePopulations,
} from './cultures'

const { profile } = createCultureTree(initialCultures)

it('rejects duplicate IDs, invalid parents, cycles and direct root membership', () => {
  const a = { id: 'a', name: 'A', parent: 'b', distance: 12 }
  const b = { id: 'b', name: 'B', parent: 'a', distance: 1 }
  expect(() => createCultureTree([a, a])).toThrow(/duplicate/)
  expect(() => createCultureTree([a])).toThrow(/parent/)
  expect(() => createCultureTree([b, a])).toThrow(/cycle/)
  expect(() => createCultureTree([{ ...a, distance: -1 }])).toThrow(/distance/)
  expect(() => profile([{ root: 1 }])).toThrow(/Unknown/)
  expect(() => profile([{ german: -1 }])).toThrow(/population/)
})

it('conserves the national and city totals across all initial countries', () => {
  expect(initialCultures).toHaveLength(86)
  const ids = Object.keys(
    initialCultureShares,
  ) as (keyof typeof initialCultureShares)[]
  expect(ids.toSorted()).toEqual(earthCountries.map((c) => c.id).sort())
  const world = []
  for (const id of ids) {
    const country = earthCountries.find((c) => c.id === id)!
    const populations = country.cities.map((city) => city.population)
    const cities = initialCulturePopulations(id, populations)
    expect(cities.map((c) => profile([c]).total)).toEqual(populations)
    expect(profile(cities).direct).toEqual(
      profile(initialCulturePopulations(id, [country.population])).direct,
    )
    expect(initialCulturePopulations(id, [100])).toEqual([
      initialCultureShares[id],
    ])
    world.push(...cities)
  }
  expect(profile(world).total).toBe(5494959736)
})

it('breaks remainder ties by ID and respects exhausted quotas even in tiny cities', () => {
  // 97 Korean, 2 Han, 1 Kinh per hundred. At 50 the tied half goes to Kinh.
  expect(initialCulturePopulations('kr', [50])).toEqual([
    { korean: 48, han: 1, kinh: 1 },
  ])
  const sites = initialCulturePopulations('kr', [...Array(100).fill(1), 0])
  expect(profile(sites).total).toBe(100)
  expect(sites.at(-1)).toEqual({})
  expect(Object.fromEntries(profile(sites).direct)).toEqual(
    initialCultureShares.kr,
  )
  expect(() => initialCulturePopulations('kr', [1.5])).toThrow(/population/)
})

it('keeps direct and descendant populations distinct and defers empty comparisons', () => {
  const nation = profile([{ german: 60, french: 30 }, {}, { european: 10 }])
  expect(nation.direct.get('european')).toBe(10)
  expect(nation.branches.find((b) => b.id === 'european')?.people).toBe(100)
  expect(cultureDistance(nation, profile([]))).toBeUndefined()
  const legacy = profile([{ unrecorded: 5, british: 2 }])
  expect(legacy.total).toBe(7)
  expect(cultureDistance(nation, legacy)).toBeUndefined()
})

it('sums branch differences symmetrically and only caps the final distance', () => {
  const a = profile([{ german: 60, french: 40 }])
  const b = profile([{ german: 40, french: 60 }])
  const parent = profile([{ european: 1 }])
  expect(cultureDistance(a, b)).toBeCloseTo(3.6)
  expect(cultureDistance(a, b)).toBe(cultureDistance(b, a))
  expect(cultureDistance(a, profile([{ french: 2, german: 3 }]))).toBe(0)
  expect(
    cultureDistance(profile([{ german: 1 }]), profile([{ french: 1 }])),
  ).toBe(18)
  expect(
    cultureDistance(profile([{ american: 1 }]), profile([{ british: 1 }])),
  ).toBe(14)
  expect(cultureDistance(parent, profile([{ french: 1, german: 1 }]))).toBe(9)
  expect(
    cultureDistance(parent, profile([{ french: 2, german: 2, european: 1 }])),
  ).toBeCloseTo(7.2)
  expect(
    cultureDistance(profile([{ russian: 1 }]), profile([{ basque: 1 }])),
  ).toBe(100)
  expect(
    cultureDistance(
      profile([{ russian: 1, basque: 1 }]),
      profile([{ basque: 1 }]),
    ),
  ).toBe(59)
})
