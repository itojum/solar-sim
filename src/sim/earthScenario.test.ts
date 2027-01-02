import { restoreUnionLedger } from './unionLedger'
import { expect, it } from 'vitest'
import { restoreCultures } from './cultureLedger'
import { countryEquipment } from '../data/countryEquipment'
import { earthCountries } from '../data/earthCountries'
import { createWorld, step } from './index'
import { layOutWorld } from './shapes'
import { restoreCalibration } from './calibration'

it.each([2026, 0])(
  '地球25か国で人口、船、決算と保存後の進行を照合する seed %i',
  (seed) => {
    const w = createWorld(seed, 'countries')
    const bases = Object.values(w.bases)
    expect(w.scenario).toBe('countries')
    expect(w.unionLedger!.unions).toHaveLength(9)
    expect(w.unionLedger!.unions[0].members).toHaveLength(25)
    expect(Object.keys(w.factions)).toHaveLength(25)
    expect(bases).toHaveLength(59)
    expect(bases.reduce((sum, b) => sum + b.population, 0)).toBe(5_494_959_736)
    const station = bases.find((b) => b.kind === 'station')!
    expect(station.population).toBe(12)
    expect(station.cultures!.total).toBe(12)
    expect(bases.reduce((sum, b) => sum + b.cultures!.total, 0)).toBe(
      5_494_959_736,
    )
    expect(w.factions[station.ownerId].countryId).toBe('us')
    expect(w.bodyAccounts!.earth.gdp * w.usdPerCr!).toBeCloseTo(
      103_207_318_000_000,
      0,
    )
    let withinTarget = 0
    for (const country of earthCountries) {
      const f = Object.values(w.factions).find(
        (f) => f.countryId === country.id,
      )!
      const owned = bases.filter((b) => b.ownerId === f.id)
      expect(owned.reduce((sum, b) => sum + (b.parked?.length ?? 0), 0)).toBe(4)
      expect(w.bases[f.capitalId].cityId).toBe(country.cities[0].id)
      for (const city of country.cities) {
        const base = owned.find((b) => b.cityId === city.id)!
        expect(base.industry).toBe(
          (base.population / 1000) *
            countryEquipment[country.id].linesPerThousand,
        )
        expect(base.population).toBe(
          city.population - (city.id === 'us-washington' ? 12 : 0),
        )
      }
      const a = f.accounts!
      expect(a.gdp).toBeCloseTo(a.gross - a.intermediate, 3)
      expect(a.gdp).toBeGreaterThan(0)
      const ratio = (a.gdp * w.usdPerCr!) / (country.gdpMillion * 1_000_000)
      if (Math.abs(ratio - 1) <= 0.05) withinTarget++
    }
    // Allow changes in marginal cases as production and trade evolve.
    expect(withinTarget).toBeGreaterThanOrEqual(18)
    const loaded = JSON.parse(JSON.stringify(w)) as typeof w
    layOutWorld(loaded)
    restoreCultures(loaded)
    restoreUnionLedger(loaded)
    expect(loaded.unionLedger).toEqual(w.unionLedger)
    expect(loaded.factions.f0.countryId).toBe('us')
    expect(loaded.bases.b0.cityId).toBe('us-washington')
    expect(
      restoreCalibration(loaded, () => {
        throw Error('unexpected recalibration')
      }),
    ).toBeUndefined()
    for (let i = 0; i < 30; i++) {
      step(w)
      step(loaded)
    }
    for (const b of Object.values(w.bases)) {
      expect(b.cultures!.total, b.name).toBe(Math.floor(b.population))
      expect(Object.values(b.cultures!.people).reduce((a, n) => a + n, 0)).toBe(
        b.cultures!.total,
      )
    }
    expect(JSON.stringify(loaded) === JSON.stringify(w)).toBe(true)
    expect(loaded.bodyAccounts).toEqual(w.bodyAccounts)
    expect(Number.isFinite(w.bodyAccounts!.earth.gdp)).toBe(true)
  },
  30000,
)
