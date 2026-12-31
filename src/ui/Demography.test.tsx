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
            Array.from(b.demography!.ages!)
              .slice(bounds[i], bounds[i + 1])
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
  expect(africa[0] - japan[0]).toBeCloseTo(0.22, 10)
  expect(japan[3] - africa[3]).toBeCloseTo(0.09, 10)
  for (let day = 0; day < 3 * YEAR; day++) step(w)
  const laterAfrica = check('アフリカ')
  const laterJapan = check('日本')
  expect(laterAfrica[0] - laterJapan[0]).toBeGreaterThan(0.17)
  expect(laterJapan[3] - laterAfrica[3]).toBeGreaterThan(0.07)
  expect(laterAfrica[0]).not.toBeCloseTo(africa[0], 3)
  expect(laterJapan[3]).not.toBeCloseTo(japan[3], 3)
}, 60000)

it('counts occupied liner seats once at the home port, separately from passengers', () => {
  const w = createWorld(2026)
  const home = w.bases.b0
  home.liners = { seats: 0, cash: 0, away: [], berth: 1, sent: 0, closed: {} }
  const ship = {
    id: 'test',
    name: '移民船',
    kind: 'cargo' as const,
    ownerId: home.ownerId,
    bodyId: home.bodyId,
    originId: home.id,
    cargo: { ...home.stock },
    dvLeft: 0,
    strength: 0,
    passengers: 120,
    berths: 110,
  }
  w.ships.test = ship
  w.ships.other = { ...ship, id: 'other', originId: 'b1' }
  const render = () => renderToStaticMarkup(<Demography bases={[home]} w={w} />)
  const html = render()
  expect(html).toContain('110席')
  expect(html).toContain('1か所の港')
  expect(html).toContain('乗船中の移住者 <b>120 人</b>')
  w.ships.second = { ...ship, id: 'second' }
  home.liners.seats = 20
  home.liners.away.push({ day: w.day + 1, seats: 30 })
  expect(render()).toContain('270席')
  expect(render()).toContain('1か所の港')
})
