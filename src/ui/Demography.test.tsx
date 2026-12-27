import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { YEAR } from '../sim/core'
import { Demography, populationTotals } from './Demography'

it('displays population-weighted national age shares at opening and after three years', () => {
  const w = createWorld(2026)
  function check(region: string) {
    const bases = Object.values(w.bases).filter(
      (b) =>
        w.factions[b.ownerId].region === region && b.status !== 'abandoned',
    )
    const { ages, population } = populationTotals(bases)
    const html = renderToStaticMarkup(<Demography bases={bases} w={w} />)
    expect(population).toBe(bases.reduce((n, b) => n + b.population, 0))
    const bounds = [0, 4, 8, 13, 21]
    ages.forEach((share, i) => {
      const group = bases.reduce(
        (n, b) =>
          n +
          b.population *
            b
              .demography!.ages!.slice(bounds[i], bounds[i + 1])
              .reduce((a, x) => a + x, 0),
        0,
      )
      expect(share).toBeCloseTo(group / population, 10)
      expect(html).toContain('<b>' + (share * 100).toFixed(1) + '%</b>')
    })
    return ages
  }
  const africa = check('アフリカ')
  const japan = check('日本')
  expect(africa[0] - japan[0]).toBeCloseTo(0.33, 10)
  expect(japan[3] - africa[3]).toBeCloseTo(0.26, 10)
  for (let day = 0; day < 3 * YEAR; day++) step(w)
  const laterAfrica = check('アフリカ')
  const laterJapan = check('日本')
  expect(laterAfrica[0] - laterJapan[0]).toBeGreaterThan(0.2)
  expect(laterJapan[3] - laterAfrica[3]).toBeGreaterThan(0.15)
  expect(laterAfrica[0]).not.toBeCloseTo(africa[0], 3)
  expect(laterJapan[3]).not.toBeCloseTo(japan[3], 3)
}, 60000)
