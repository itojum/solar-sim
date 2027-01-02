import { expect, it, vi } from 'vitest'
import { populationShares, regionOf, regions } from '../data/regions'
import { earthCountries } from '../data/earthCountries'
import { products } from './products'
import { factoryFor } from './factories'
import { addPerson, baseline, resources } from './core'
import { coldWorld, createWorld, step, type World } from './index'
import { arrivals, launch, transfer } from './logistics'
import { secede } from './politics'
import { completed, research, selectProject } from './technology'

it.each([2026, 0])(
  'opens random nations on ten regions with forty-five cities for seed %i',
  (seed) => {
    const w = createWorld(seed, true)
    const bases = Object.values(w.bases)
    const cities = bases.filter((b) => b.kind === 'city')
    expect(cities).toHaveLength(45)
    expect(new Set(cities.map((b) => b.name)).size).toBe(45)
    expect(cities.reduce((n, b) => n + b.population, 0)).toBe(8_200_000_000)
    for (const [region, millions] of [
      ['日本', 725],
      ['中国', 1145],
    ] as const) {
      const sites = cities.filter(
        (b) => w.factions[b.ownerId].region === region,
      )
      expect(sites.reduce((sum, b) => sum + b.population, 0)).toBe(
        millions * 1_000_000,
      )
    }
    const nations = Object.values(w.factions)
    expect(nations.map((f) => f.region)).toEqual(Object.keys(regions))
    expect(new Set(nations.map((f) => f.color)).size).toBe(10)
    let gdp = 0
    for (const f of nations) {
      const region = regionOf(f)!
      const homes = bases.filter((b) => b.ownerId === f.id)
      expect(w.bases[f.capitalId].name).toBe(region.cities[0].name)
      const sites = homes.filter((b) => b.kind === 'city')
      const shares = populationShares[regions[f.region!].cities.length]
      expect(sites.map((b) => b.population)).toEqual(
        shares.map((percent) => region.millions * percent * 10_000),
      )
      expect(sites.reduce((sum, b) => sum + b.industry!, 0)).toBe(
        region.millions * 1000,
      )
      expect(sites.filter((b) => b.facilities[5]?.level)).toHaveLength(2)
      expect(sites.flatMap((b) => b.parked ?? [])).toHaveLength(4)
      for (const city of region.cities) {
        const b = homes.find((b) => b.name === city.name)!
        const item = products.findIndex((p) => p.name === city.focus)
        expect(item).toBeGreaterThanOrEqual(5)
        expect(b.cityFocus).toBe(city.focus)
        expect(b.factories).toContain(factoryFor(item))
        expect([b.weather.lat, b.weather.lon]).toEqual(city.coordinates)
        expect(b.facilities[resources.indexOf(city.specialty)].level).toBe(5)
      }
      expect(f.accounts!.gdp).toBeGreaterThan(0)
      expect(f.accounts!.gdp).toBe(
        homes.reduce((n, b) => n + b.accounts!.gdp, 0),
      )
      gdp += f.accounts!.gdp
      const person = addPerson(w, f, '提督')
      expect(
        region.people.some(([given, family]) =>
          given.some((first) =>
            family.some(
              (last) =>
                person.name ===
                (region.familyFirst ? last + first : first + '・' + last),
            ),
          ),
        ),
      ).toBe(true)
    }
    expect(gdp / w.bodyAccounts!.earth.gdp).toBeCloseTo(1, 12)
  },
)

it.each([2026, 0])(
  'gives the 25 countries the products, names and technology of their region for seed %i',
  (seed) => {
    const w = createWorld(seed)
    const nations = Object.values(w.factions)
    expect(nations.map((f) => f.name)).toEqual(
      earthCountries.map((c) => c.name),
    )
    for (const [i, country] of earthCountries.entries()) {
      const f = nations[i]
      const region = regionOf(f)!
      expect(f.region).toBe(country.region)
      const person = addPerson(w, f, '提督')
      expect(
        region.people.some(([given, family]) =>
          given.some((first) =>
            family.some(
              (last) =>
                person.name ===
                (region.familyFirst ? last + first : first + '・' + last),
            ),
          ),
        ),
      ).toBe(true)
      const sites = Object.values(w.bases).filter(
        (b) => b.ownerId === f.id && b.kind === 'city',
      )
      expect(sites.filter((b) => b.facilities[5]?.level)).toHaveLength(2)
      for (const city of country.cities) {
        const b = sites.find((b) => b.cityId === city.id)!
        const item = products.findIndex((p) => p.name === city.focus)
        expect(item).toBeGreaterThanOrEqual(5)
        expect(b.cityFocus).toBe(city.focus)
        expect(b.factories).toContain(factoryFor(item))
        const d = b.demography!
        expect(d.young + d.adult + d.mature + d.elder).toBeCloseTo(1, 8)
        expect(Math.min(d.young, d.adult, d.mature, d.elder)).toBeGreaterThan(0)
        expect([b.weather.lat, b.weather.lon]).toEqual(city.coordinates)
        expect(b.facilities[resources.indexOf(city.specialty)].level).toBe(5)
      }
      const [installed, field, studies] = region.opening
      const levels = baseline()
      const count = baseline()
      for (const design of installed) {
        levels[design] = 2
        count[design] = completed(2)
      }
      expect(installed).not.toContain(field)
      expect(f.tech).toEqual(levels)
      expect(f.knowledge!.levels).toEqual(levels)
      expect(f.knowledge!.count).toEqual({ ...count, [field]: 1 + studies })
    }
  },
)

it.each([2026, 0])(
  'preserves distinct national technology levels through the first research cycle for seed %i',
  (seed) => {
    const w = createWorld(seed)
    const profiles = () => Object.values(w.factions).map((f) => ({ ...f.tech }))
    const initial = profiles()
    expect(new Set(initial.map((tech) => JSON.stringify(tech))).size).toBe(10)
    const totals = initial.map((tech) =>
      Object.values(tech).reduce((a, b) => a + b, 0),
    )
    expect(new Set(totals)).toEqual(new Set([11, 12, 13]))
    // Countries take turns on different days of a 30-day cycle.
    for (let day = 0; day < 30; day++) step(w)
    expect(profiles()).toEqual(initial)
  },
)

it('keeps the founding language through settlement, independence and reload', () => {
  const w = createWorld(2026)
  const f = Object.values(w.factions).find((x) => x.name === '日本')!
  const home = w.bases[f.capitalId]
  const route = transfer(w, 'earth', 'moon', f)!
  const ship = launch(w, 'colony', f, home, route)
  ship.passengers = 100
  home.population -= 100
  w.day = route.arrive
  arrivals(w)
  const b = Object.values(w.bases).find((x) => x.bodyId === 'moon')!
  expect(regions.日本.settlements.map((n) => n + '基地')).toContain(b.name)
  Object.assign(b, { identity: 90, unrest: 90 })
  b.population = 100000
  b.status = 'stable'
  b.independence = { owner: f.id, day: w.day - 30, months: 11 }
  secede(w, b, f)
  const child = w.factions[b.ownerId]
  expect(child.name).toBe(b.name.replace(/基地$/, '自治領'))
  const loaded: World = JSON.parse(JSON.stringify(w))
  expect(loaded.factions[child.id].region).toBe('日本')
  expect(addPerson(loaded, loaded.factions[child.id], '指導者')).toEqual(
    addPerson(w, child, '指導者'),
  )
})

it('keeps unassigned nations and their naming rules', () => {
  const w = createWorld(0)
  const f = w.factions.f0
  delete f.region
  f.name = '旧連邦'
  expect(f.name).toBe('旧連邦')
  expect(regionOf(f)).toBeUndefined()
  expect(addPerson(w, f, '提督').name).toContain('・')
})

it('applies identical project selection and research progress to every regional label', () => {
  const w = createWorld(2026)
  const f = w.factions.f0
  const homes = Object.values(w.bases).filter((b) => b.ownerId === f.id)
  const simulate = (region: typeof f.region) => {
    const nation = structuredClone(f)
    nation.region = region
    nation.project = selectProject(w, nation, homes)
    research(w, nation, homes)
    return [nation.project, nation.research, nation.knowledge, nation.tech]
  }
  const standard = simulate(undefined)
  for (const other of Object.values(w.factions))
    expect(simulate(other.region)).toEqual(standard)
})

it('reproduces fictional countries and redistributes the full set of starting technologies', async () => {
  const sim = await vi.importActual<typeof import('./index')>('./index')
  const rows = (world: World) =>
    Object.values(world.factions).map((f) => [
      f.name,
      JSON.stringify(f.knowledge!.count),
    ])
  // The cold fixture keeps each region's own technology.
  const initial = rows(coldWorld(2026))
  const random = rows(sim.createWorld(2026, true))
  expect(random).toEqual(rows(sim.createWorld(2026, true)))
  expect(random).not.toEqual(rows(sim.createWorld(0, true)))
  expect(new Set(random.map(([name]) => name)).size).toBe(10)
  const profiles = (list: string[][]) => list.map(([, profile]) => profile)
  expect(profiles(random)).not.toEqual(profiles(initial))
  expect(profiles(random).sort()).toEqual(profiles(initial).sort())
  expect(
    new Set(
      profiles(random).map((p) =>
        Object.values(JSON.parse(p) as Record<string, number>).reduce(
          (a, b) => a + b,
          0,
        ),
      ),
    ).size,
  ).toBeGreaterThan(1)
}, 30000)
