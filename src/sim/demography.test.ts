import { initializeAges } from './mortality'
import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import {
  census,
  demographicMonth,
  planPopulation,
  participation,
} from './demography'
import { researchSnapshot, populationFlows } from './researchHistory'
it('models natural decline without famine and allows a young population to grow', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = census(b)
  Object.assign(d, {
    young: 0.12,
    adult: 0.15,
    mature: 0.36,
    elder: 0.37,
    transition: 1,
  })
  initializeAges(d)
  planPopulation(b, f, 0.12, 0.8, 1, 0.008)
  expect(b.growth).toBeLessThan(0)
  expect(participation(b)).toBeLessThan(0.48)
  Object.assign(d, { young: 0.3, adult: 0.35, mature: 0.27, elder: 0.08 })
  initializeAges(d)
  planPopulation(b, f, 0.4, 0.8, 1, 0.008)
  expect(b.growth).toBeGreaterThan(0)
})
it('ages once per closing and retains only twelve periods of flows', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    d = census(b)
  for (let i = 0; i < 13; i++) {
    d.births = 10
    d.deaths = 20
    d.war = 2
    d.crisis = 3
    d.incoming = 70
    d.outgoing = 80
    demographicMonth(b)
  }
  expect(d.trend).toEqual([120, 240, 24, 36, 840, 960])
  expect(d.recent).toHaveLength(12)
  expect(d.young + d.adult + d.mature + d.elder).toBeCloseTo(1, 12)
  const data = researchSnapshot(w)
  expect(populationFlows(data, 'base', b.id).slice(0, 2)).toEqual([-180, -120])
  expect(populationFlows(data, 'nation', b.ownerId).slice(0, 2)).toEqual([
    -180, -120,
  ])
})
it('records migration separately from births and deaths and survives save/resume', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 60; i++) step(w)
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 60; i++) {
    step(copy)
    step(w)
  }
  const d = w.bases.b0.demography!
  expect(d.trend[0]).toBeGreaterThan(0)
  expect(d.trend[1]).toBeGreaterThan(0)
  expect(d).toEqual(copy.bases.b0.demography)
})

it('varies regional age profiles while conserving global cohorts and participation', () => {
  for (const seed of [0, 77, 2026]) {
    const cities = Object.values(createWorld(seed).bases).filter(
      (b) => b.kind === 'city',
    )
    const ages = cities.map((b) => census(b).elder)
    expect(Math.max(...ages) - Math.min(...ages)).toBeGreaterThan(0.08)
    for (const [key, share] of Object.entries({
      young: 0.31,
      adult: 0.29,
      mature: 0.28,
      elder: 0.12,
    })) {
      expect(
        cities.reduce(
          (n, b) =>
            n +
            census(b)[key as 'young' | 'adult' | 'mature' | 'elder'] *
              b.population,
          0,
        ) / 8.2e9,
      ).toBeCloseTo(share, 10)
    }
    expect(
      cities.reduce((n, b) => n + b.population * participation(b), 0) / 8.2e9,
    ).toBeCloseTo(0.48, 10)
    for (const b of cities) {
      const d = census(b)
      expect(d.ages).toHaveLength(21)
      expect(d.ages!.every((n) => n > 0)).toBe(true)
      expect(Array.from(d.ages!).slice(4, 8).reduce((a, n) => a + n, 0)).toBeCloseTo(
        d.adult,
        12,
      )
      expect(Array.from(d.ages!).slice(13).reduce((a, n) => a + n, 0)).toBeCloseTo(
        d.elder,
        12,
      )
    }
  }
})

it('restores legacy census shares and resolves mortality among older cohorts', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = census(b)
  delete d.ages
  delete d.hazards
  planPopulation(b, f, 0.3, 1, 1, 0.008)
  expect(d.ages).toHaveLength(21)
  expect(Array.from(d.ages!).slice(13).reduce((a, b) => a + b, 0)).toBeCloseTo(d.elder, 12)
  const ages = d.ages!
  ages.fill(0)
  ages[13] = 1
  planPopulation(b, f, 0.3, 1, 1, 0.008)
  const younger = d.dailyDeath,
    standard = d.standardMortality
  ages[13] = 0
  ages[19] = 1
  planPopulation(b, f, 0.3, 1, 1, 0.008)
  expect(d.dailyDeath).toBeGreaterThan(younger * 5)
  expect(d.standardMortality).toBe(standard)
  expect(d.lifeExpectancy).toBeGreaterThan(d.healthyLife!)
  expect(d.healthyLife).toBeGreaterThan(0)
  d.births = 100
  d.deaths = 120
  demographicMonth(b)
  expect(ages[20]).toBeGreaterThan(0)
  expect(ages[0]).toBeGreaterThan(0)
  expect(Array.from(ages).reduce((s, n) => s + n, 0)).toBeCloseTo(1, 12)
})

it('connects local medical capacity to life tables and unmet care to families', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = census(b)
  for (let i = 0; i < 30; i++) step(w)
  const market = b.serviceMarket!
  f.tech.medicine = 5
  for (const name of ['医療', '介護', '保育'] as const) {
    market[name].served = market[name].need
  }
  const plan = () => {
    d.transition = 0.5
    d.stress = 0.2
    planPopulation(b, f, 0.3, 0.64, 1, 0.008)
  }
  plan()
  const life = d.lifeExpectancy!,
    health = d.healthyLife!,
    rate = d.standardMortality!,
    birth = d.dailyBirth,
    force = participation(b)
  for (const name of ['医療', '介護', '保育'] as const) market[name].served = 0
  plan()
  expect(d.standardMortality).toBeGreaterThan(rate)
  expect(d.lifeExpectancy).toBeLessThan(life)
  expect(d.healthyLife).toBeLessThan(health)
  expect(d.dailyBirth).toBeLessThan(birth)
  expect(participation(b)).toBeLessThan(force)
})

it('uses local medicine and penalizes radiation, damage and poor nutrition', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = census(b)
  b.kind = 'colony'
  b.bodyId = 'moon'
  f.tech.medicine = 5
  b.local = { levels: { ...f.tech, medicine: 1 }, progress: { ...f.tech } }
  const rate = () => {
    planPopulation(b, f, 0.3, 1, 1, 0.008)
    return d.standardMortality!
  }
  const low = rate()
  b.local.levels.medicine = 5
  const high = rate()
  expect(low).toBeGreaterThan(high)
  b.bodyId = 'europa'
  const exposed = rate()
  expect(exposed).toBeGreaterThan(high)
  b.basicCoverage = 0.5
  b.damage = 0.5
  expect(rate()).toBeGreaterThan(exposed)
})

it('expands senior labour supply gradually only as healthy life and hiring opportunities allow', () => {
  const city = createWorld(2026).bases.b0
  const assess = (healthyLife: number, vacancyRate: number) => {
    const b = structuredClone(city)
    b.labor = {
      force: 1000,
      employed: 1000,
      unemployed: 0,
      payroll: 1,
      reference: 1,
      unemployment: 0,
      incomeTax: 0,
      automation: 1,
      vacancyRate,
    }
    const d = census(b)
    d.healthyLife = healthyLife
    demographicMonth(b)
    const first = d.seniorParticipation!
    for (let i = 1; i < 12; i++) demographicMonth(b)
    expect(d.seniorParticipation!).toBeLessThanOrEqual(d.elder)
    return { first, after: d.seniorParticipation!, force: participation(b) }
  }
  const tight = assess(77, 0.2),
    quiet = assess(77, 0),
    poor = assess(63, 0.2)
  expect(tight.after).toBeGreaterThan(tight.first)
  expect(tight.force).toBeGreaterThan(quiet.force)
  expect(quiet.force).toBeGreaterThan(poor.force)
  expect(poor.after).toBe(0)
})

it('lowers births with prosperity by the same rule in cities and colonies', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 31; i++) step(w)
  const b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = census(b)
  const births = (prosperity: number) => {
    d.prosperity = prosperity
    d.strain = 1
    planPopulation(b, f, 0.2, 1, 1, 0.008)
    return (40 * d.dailyBirth * 365.25) / (b.population * d.adult)
  }
  for (const kind of ['city', 'colony'] as const) {
    b.kind = kind
    const poor = births(0),
      rich = births(1)
    expect(poor).toBeGreaterThan(rich)
    // Families stay close to replacement even where life is best.
    expect(rich).toBeGreaterThan(1.9)
    expect(rich).toBeLessThan(2.3)
    expect(poor).toBeLessThan(2.8)
  }
  const city = ((b.kind = 'city'), births(0.6))
  b.kind = 'colony'
  expect(births(0.6)).toBeCloseTo(city, 10)
})
it('postpones births in a crisis but raises them under lasting poverty', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 31; i++) step(w)
  const b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = b.demography!
  const rate = () => {
    planPopulation(b, f, 0.2, 1, 1, 0.008)
    planPopulation(b, f, 0.2, 1, 1, 0.008)
    return d.dailyBirth / (b.population * d.adult)
  }
  const before = rate()
  b.labor!.unemployment = 0.4
  b.households!.means = 1
  b.households!.support = 0
  expect(rate()).toBeLessThan(before)
  for (let i = 0; i < 600; i++) demographicMonth(b)
  expect(rate()).toBeGreaterThan(before)
})
it('starts the long averages of an older save at the current values', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 31; i++) step(w)
  const b = w.bases.b0,
    d = b.demography!
  delete d.prosperity
  delete d.strain
  delete b.households!.means
  delete b.households!.support
  delete b.households!.aid
  for (let i = 0; i < 31; i++) step(w)
  expect(d.prosperity).toBeGreaterThan(0)
  expect(d.strain).toBeGreaterThanOrEqual(0)
  expect(b.households!.means).toBeGreaterThan(1)
  expect(d.dailyBirth).toBeGreaterThan(0)
})
it('defers births on a local purchasing power loss without imposing deaths from GDP', () => {
  const w = createWorld(0),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    d = census(b)
  d.strain = 1
  d.prosperity = 0.55
  d.usualMeans = 6
  const plan = (means: number) => {
    b.households!.means = means
    planPopulation(b, f, 0.2, 1, 1, 0.008)
    return d.dailyBirth
  }
  const stable = plan(6),
    deaths = d.dailyDeath
  expect(plan(3)).toBeLessThan(stable)
  expect(d.dailyDeath).toBeCloseTo(deaths, 6)
  expect(plan(6)).toBeCloseTo(stable, 6)
  delete d.usualMeans
  expect(plan(3)).toBeCloseTo(stable, 6)
})

it('carries ages, work histories and twelve closings in a single Zig batch per month', async ({
  onTestFinished,
}) => {
  const { closeDemography } = await import('./demography')
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const bases = Object.values(createWorld(2026).bases)
  const ref = structuredClone(bases)
  function advance(sites: typeof bases) {
    for (let month = 0; month < 13; month++) {
      for (const b of sites) {
        const d = census(b)
        d.births = 10
        d.deaths = 8
        d.incoming = 5
        d.outgoing = 4
        d.pensionOrigins ??= { elsewhere: 1 }
      }
      closeDemography(sites)
    }
  }
  advance(ref)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  advance(bases)
  expect(e.world!.counts[37]).toBe(13)
  for (const [j, b] of bases.entries()) {
    const d = census(b),
      original = census(ref[j])
    expect(d.pensionOrigins).toEqual(original.pensionOrigins)
    expect(d.trend).toEqual(original.trend)
    expect(d.recent).toEqual(original.recent)
    for (const field of ['ages', 'workYears'] as const)
      for (const [i, value] of (d[field] ?? []).entries())
        expect(value).toBeCloseTo(original[field]![i], 10)
    expect(d.seniorParticipation).toBeCloseTo(original.seniorParticipation!, 12)
  }
}, 30000)

it('matches vital rates under a blockade, with radiation and limited care', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(2026)
  const f = w.factions.f0
  const sites = (['city', 'station', 'colony'] as const).map((kind) => {
    const b = structuredClone(w.bases.b0)
    b.kind = kind
    b.blockade = 'f1'
    b.basicCoverage = 0.72
    b.damage = 0.13
    b.bodyId = kind === 'city' ? 'earth' : 'mars'
    census(b).usualMeans = 5
    return b
  })
  const ref = structuredClone(sites)
  for (const b of ref) planPopulation(b, f, 0.11, 0.23, 0.56, 0.022)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  for (const [i, b] of sites.entries()) {
    planPopulation(b, f, 0.11, 0.23, 0.56, 0.022)
    const d = census(b),
      r = census(ref[i])
    for (const key of [
      'lifeExpectancy',
      'healthyLife',
      'standardMortality',
      'dailyBirth',
      'dailyDeath',
      'dailyWar',
    ] as const)
      expect(d[key]!).toBeCloseTo(r[key]!, 8)
    for (let j = 0; j < 21; j++)
      expect(d.hazards![j]).toBeCloseTo(r.hazards![j], 12)
    expect(b.growth).toBeCloseTo(ref[i].growth, 8)
  }
  expect(e.world!.counts[38]).toBe(3)
})
