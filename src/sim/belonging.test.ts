import { it, expect } from 'vitest'
import { earthCountries } from '../data/earthCountries'
import {
  roots,
  reviewBelonging,
  belonging,
  migrationFriction,
} from './belonging'
import {
  cultureLedger,
  boardCultures,
  landCultures,
  restoreCultures,
  transferCultures,
} from './cultureLedger'
import type { Base, World, Ship } from './types'
function site(country: string) {
  const b = {
    ownerId: country,
    id: country,
    bodyId: 'earth',
    population: 100,
    cityId: earthCountries.find((c) => c.id === country)!.cities[0].id,
    cultures: cultureLedger({ german: 100 }),
  } as Base
  b.cultures!.ties = roots(b)
  return b
}
it('地球と地域は別に更新し、戦域の外や無関係な国に波及させない', () => {
  const de = site('de'),
    au = site('au')
  const w = {
    bases: { de, au },
    factions: { de: {}, au: {} },
    wars: [{ attacker: 'de', defender: 'fr', targetId: 'de' }],
  } as unknown as World
  expect(belonging(w, 'de', '地球')).toBe(5)
  expect(roots(site('br')).南米).toBe(50)
  reviewBelonging(w)
  expect(de.cultures!.ties).toEqual({ earth: 2, 欧州: 62 })
  expect(au.cultures!.ties).toEqual({ earth: 5, オセアニア: 25 })
  expect(migrationFriction(w)(de, au)).toBe(0)
  au.cultures!.people = { french: 100 }
  expect(migrationFriction(w)(de, au)).toBeGreaterThan(0)
  expect(de.cultures!.people).toEqual({ german: 100 })
})
it('航行中の帰属度を保持し、居住区への交代と遭難を二重計上しない', () => {
  const a = site('de'),
    b = site('au')
  const ship = { passengers: 25 } as Ship
  boardCultures(a, ship)
  a.cultures!.ties!.欧州 = 40
  landCultures(b, JSON.parse(JSON.stringify(ship)))
  expect(b.cultures!.ties!.欧州).toBe(13)
  expect(b.cultures!.ties!.オセアニア).toBe(20)
  const habitat = { cultures: cultureLedger() }
  for (let i = 0; i < 500; i++) {
    transferCultures(b, habitat, 12)
    transferCultures(habitat, b, 12)
  }
  boardCultures(a, { passengers: 10 })
  expect(a.cultures!.total + b.cultures!.total + habitat.cultures.total).toBe(
    190,
  )
})
it('旧地域国家とランダム国家は出自を捏造しない', () => {
  for (const randomNations of [true, false]) {
    const b = site('de')
    b.id = "b"
    delete b.cultures
    const w = {
      randomNations,
      bases: { b },
      factions: { de: {} },
      ships: { s: { ownerId: 'de', passengers: 3 } },
      orbitalDepots: { b: { habitat: { people: 6 } } },
    } as unknown as World
    restoreCultures(w, true)
    expect(w.bases.b.cultures?.people).toEqual({ unrecorded: 100 })
    expect(w.ships.s.passengerCultures).toEqual({ unrecorded: 3 })
    expect(w.orbitalDepots!.b.habitat!.cultures!.people).toEqual({
      unrecorded: 6,
    })
    expect(w.unionLedger).toBeUndefined()
  }
})
