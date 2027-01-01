import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { createWorld, relationKey, step } from './index'
import { migrate } from './migration'
import { census } from './demography'
import { careers } from './pension'
import { serveStations } from './station'

it('keeps legacy pension keys lazy and ordered during ground migration', ({
  onTestFinished,
}) => {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  for (const site of Object.values(w.bases))
    if (site !== a && site !== b && site.kind === 'city') site.blockade = 'f3'
  w.relations[relationKey(a.ownerId, b.ownerId)] = 70
  a.labor!.unemployment = 0.35
  a.labor!.staffingGapRate = 0
  a.unrest = 85
  b.labor!.unemployment = 0
  b.labor!.staffingGapRate = 0.12
  b.unrest = 0
  census(a)
  census(b)
  delete a.demography!.workYears
  delete a.demography!.pensionOrigins
  delete a.demography!.groundMove
  b.demography!.pensionOrigins = { old: 1e-16, f2: 0.45, f1: 0.55 }
  const copy = structuredClone(w)
  migrate(w)
  expect(a.demography!.outgoing).toBeGreaterThan(0)
  expect(Object.keys(b.demography!.pensionOrigins)).toEqual([
    'f2',
    'f1',
    a.ownerId,
  ])
  setEngine(testEngine())
  onTestFinished(() => setEngine(undefined))
  migrate(copy)
  for (const p of [a, b])
    expect(JSON.stringify(copy.bases[p.id].demography)).toBe(
      JSON.stringify(p.demography),
    )
})

it('uses the returned crew’s pension mix for the replacement station crew', ({
  onTestFinished,
}) => {
  const w = createWorld(0)
  for (let i = 0; i < 60; i++) step(w)
  const station = Object.values(w.bases).find((b) => b.kind === 'station')!
  station.population = 5
  station.cycles!.oxygenReserve = 0
  w.bases.b0.plant!.stock[5] = 1
  const origins = { f5: 0.4, f3: 0.6 }
  station.demography!.pensionOrigins = { ...origins }
  careers(station.demography!).fill(35)
  for (const city of Object.values(w.bases)) {
    if (city.kind !== 'city' || city.ownerId !== station.ownerId) continue
    careers(city.demography!).fill(8)
    city.demography!.pensionOrigins = { f2: 0.3, f0: 0.7 }
  }
  const copy = structuredClone(w)
  serveStations(w)
  expect(station.population).toBeCloseTo(12)
  expect(station.demography!.pensionOrigins).not.toEqual(origins)
  setEngine(testEngine())
  onTestFinished(() => setEngine(undefined))
  serveStations(copy)
  for (const p of Object.values(w.bases)) {
    const d = copy.bases[p.id].demography
    expect(d?.workYears).toEqual(p.demography?.workYears)
    expect(JSON.stringify(d?.pensionOrigins)).toBe(
      JSON.stringify(p.demography?.pensionOrigins),
    )
  }
})
