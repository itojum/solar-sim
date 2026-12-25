import { expect, it, vi } from 'vitest'
import { YEAR } from './core'
import { census } from './demography'
import { coldWorld, createWorld } from './index'
import { ageMonth, mortality } from './mortality'
import { healthTech } from './healthTech'

vi.mock('./healthTech', async (original) => ({
  ...(await original<typeof import('./healthTech')>()),
  healthTech: vi.fn(() => ({
    sanitation: 0,
    treatment: 0,
    efficiency: 0,
    longevity: 0,
    adaptation: 0,
  })),
}))

it('maintains the age distribution implied by the life table at equilibrium', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const d = census(b)
  mortality(b, w.factions[b.ownerId], d, 1, 0)
  let survival = 1
  const stable = d.hazards!.map((h, i) => {
    const next = i === 20 ? 0 : survival * Math.exp(-5 * h)
    const share = (survival - next) / (h * d.lifeExpectancy!)
    survival = next
    return share
  })
  d.ages = stable.slice()
  d.births = d.deaths = (b.population * 30) / (YEAR * d.lifeExpectancy!)
  for (let i = 0; i < 120; i++) ageMonth(b, d)
  for (let i = 0; i < 21; i++) expect(d.ages[i]).toBeCloseTo(stable[i], 12)
})

it('models broad age responses with separate public sanitation and clinical effects', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0
  const d = census(b)
  const measure = (
    sanitation: number,
    treatment: number,
    longevity: number,
    drugs = 1,
  ) => {
    vi.mocked(healthTech).mockReturnValueOnce({
      sanitation,
      treatment,
      longevity,
      efficiency: 0,
      adaptation: 0,
    })
    mortality(b, w.factions[b.ownerId], d, drugs, 0)
    return { life: d.lifeExpectancy!, h: d.hazards!.slice() }
  }
  const initial = measure(0, 0, 0)
  expect(initial.life).toBeGreaterThan(72)
  expect(initial.life).toBeLessThan(76)
  const hygiene = measure(0.5, 0, 0)
  expect(hygiene.h[0] / initial.h[0]).toBeLessThan(
    hygiene.h[13] / initial.h[13],
  )
  const clinic = measure(0.5, 0.5, 0)
  expect(clinic.life).toBeGreaterThan(measure(0.5, 0.5, 0, 0).life)
  const older = measure(0.5, 0.5, 0.5)
  expect(older.h.slice(0, 13)).toEqual(clinic.h.slice(0, 13))
  expect(older.h[13]).toBeLessThan(clinic.h[13])
  expect(older.life).toBeGreaterThan(81)
  expect(older.life).toBeLessThan(88)
})
