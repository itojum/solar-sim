import { expect, it } from 'vitest'
import { regionOf, regions } from '../data/regions'
import { addPerson, newFaction, resources } from './core'
import { createWorld, type World } from './index'
import { arrivals, launch, transfer } from './logistics'
import { migrateSettlements } from './migrate'
import { selectProject } from './technology'

it.each([2026, 0])(
  'opens ten regional economies with twenty cities for seed %i',
  (seed) => {
    const w = createWorld(seed)
    const bases = Object.values(w.bases)
    const cities = bases.filter((b) => b.kind === 'city')
    expect(cities).toHaveLength(20)
    expect(new Set(cities.map((b) => b.name)).size).toBe(20)
    expect(cities.reduce((n, b) => n + b.population, 0)).toBe(8_200_000_000)
    const nations = Object.values(w.factions)
    expect(nations.map((f) => f.name)).toEqual(Object.keys(regions))
    expect(new Set(nations.map((f) => f.color)).size).toBe(10)
    let gdp = 0
    for (const f of nations) {
      const region = regionOf(f)!
      const homes = bases.filter((b) => b.ownerId === f.id)
      expect(w.bases[f.capitalId].name).toBe(region.cities[0].name)
      for (const city of region.cities) {
        const b = homes.find((b) => b.name === city.name)!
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
      const project = selectProject(w, f, homes)!
      expect(f.knowledge!.reason.includes('地域重点')).toBe(
        region.focus.includes(project),
      )
    }
    expect(gdp / w.bodyAccounts!.earth.gdp).toBeCloseTo(1, 12)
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
  const child = newFaction(w, '月自治領', b.id, '#ffffff', f)
  const loaded: World = JSON.parse(JSON.stringify(w))
  expect(loaded.factions[child.id].region).toBe('日本')
  expect(addPerson(loaded, loaded.factions[child.id], '指導者')).toEqual(
    addPerson(w, child, '指導者'),
  )
})

it('keeps unassigned nations and their naming rules in old saves', () => {
  const w = createWorld(0)
  const f = w.factions.f0
  delete f.region
  f.name = '旧連邦'
  migrateSettlements(w)
  expect(f.name).toBe('旧連邦')
  expect(regionOf(f)).toBeUndefined()
  expect(addPerson(w, f, '提督').name).toContain('・')
})
