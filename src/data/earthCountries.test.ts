import { expect, it } from 'vitest'
import { earthCountries } from './earthCountries'

const cities = earthCountries.flatMap((c) => c.cities)

it('fixes the scenario totals and gives the eight largest economies three cities', () => {
  expect(earthCountries).toHaveLength(25)
  expect(cities).toHaveLength(58)
  expect(earthCountries.reduce((n, c) => n + c.population, 0)).toBe(
    5_494_959_736,
  )
  expect(earthCountries.reduce((n, c) => n + c.gdpMillion, 0)).toBe(103_207_318)
  const ranked = [...earthCountries].sort((a, b) => b.gdpMillion - a.gdpMillion)
  for (const [rank, country] of ranked.entries()) {
    expect(country.cities).toHaveLength(rank < 8 ? 3 : 2)
  }
})

it('preserves national populations with largest remainders and capital-first ties', () => {
  for (const country of earthCountries) {
    expect(country.cities.reduce((n, c) => n + c.share, 0)).toBe(100)
    expect(country.cities.reduce((n, c) => n + c.population, 0)).toBe(
      country.population,
    )
    for (const city of country.cities) {
      expect(Number.isSafeInteger(city.population)).toBe(true)
      expect(
        Math.abs(city.population - (country.population * city.share) / 100),
      ).toBeLessThan(1)
    }
  }
  expect(cities.find((c) => c.id === 'us-washington')?.population).toBe(
    87_258_873,
  )
  const india = earthCountries.find((c) => c.id === 'in')!
  expect(india.cities.map((c) => c.population)).toEqual([
    516_818_952, 516_818_951, 442_987_673,
  ])
})

it('keeps unique identifiers, geographic areas and city coordinates', () => {
  expect(new Set(earthCountries.map((c) => c.id)).size).toBe(25)
  expect(new Set(earthCountries.map((c) => c.color)).size).toBe(25)
  expect(new Set(cities.map((c) => c.id)).size).toBe(58)
  expect(new Set(cities.map((c) => c.name)).size).toBe(58)
  expect(new Set(cities.map((c) => c.area)).size).toBe(9)
  const turkey = earthCountries.find((c) => c.id === 'tr')!
  expect(turkey.cities.map((c) => c.area)).toEqual(['西アジア', '欧州'])
  for (const city of cities) {
    const [lat, lon] = city.coordinates
    expect(Math.abs(lat)).toBeLessThanOrEqual(90)
    expect(Math.abs(lon)).toBeLessThanOrEqual(180)
  }
})
