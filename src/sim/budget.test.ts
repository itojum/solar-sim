import { expect, it } from 'vitest'
import { axisKeys } from '../data/values'
import { programmes, type Doctrine, type Programme } from './doctrine'
import { closeBudget, fiscalRoom, type Budget } from './budget'
import { YEAR } from './core'
import { createWorld, step } from './index'

function closed() {
  const w = createWorld(2026)
  for (let i = 0; i < 90; i++) step(w)
  const f = w.factions[w.bases.b0.ownerId]
  return { w, f, b: f.budget! }
}
// Close the same month twice, changing only what the treasury starts with.
function close(years: number, change?: (x: ReturnType<typeof closed>) => void) {
  const x = closed()
  x.b.reserves = x.b.trend * years
  x.b.debt = 0
  x.b.finance!.lots = []
  change?.(x)
  const opening = x.b.nextIncomeRate!
  closeBudget(x.w)
  return { ...x, opening, now: x.f.budget! }
}

const adopt = (name: Doctrine) => (x: ReturnType<typeof closed>) => {
  x.f.government = { name: '民主制', since: x.w.day }
  // Stand exactly where the course is open, with the rest in the middle.
  for (const k of axisKeys) x.f.values[k] = 50
  const { above, below }: Programme = programmes[name]
  Object.assign(x.f.values, above, below)
  x.f.course = { name, since: x.w.day, until: x.w.day + 3000 }
}

it('releases only cash beyond debt and the months a course keeps in hand', () => {
  const last = { reserves: 100, debt: 0, spending: 120, trend: 1000 } as Budget
  const course = { months: 3, draw: 0.1 }
  expect(fiscalRoom(undefined, course, false)).toBe(0)
  expect(fiscalRoom(last, course, false)).toBeCloseTo((100 - 30) / 10)
  expect(fiscalRoom({ ...last, debt: 50 }, course, false)).toBeCloseTo(2)
  expect(fiscalRoom({ ...last, debt: 90 }, course, false)).toBe(0)
  expect(fiscalRoom(last, { ...course, months: 9 }, false)).toBeCloseTo(1)
  expect(fiscalRoom(last, { ...course, draw: 0 }, false)).toBe(0)
  expect(fiscalRoom(last, course, true)).toBeCloseTo(1)
  // A hoard from an old save is limited by what ministries can carry out.
  expect(fiscalRoom({ ...last, reserves: 1e6 }, course, false)).toBeCloseTo(100)
})

it('uses idle cash for more programmes and lower income tax without inventing money', () => {
  const steady = (x: ReturnType<typeof closed>) => {
    adopt('福祉国家')(x)
    // Isolate cash policy from automatic relief for falling output or job losses.
    x.b.trend = x.f.accounts!.gdp
    for (const b of Object.values(x.w.bases))
      if (b.ownerId === x.f.id && b.labor) {
        b.labor.unemployed = 0
        b.labor.unemployment = 0
      }
  }
  const lean = close(0.05, steady),
    rich = close(3, steady)
  expect(rich.now.spending).toBeGreaterThan(lean.now.spending)
  expect(rich.now.social).toBeGreaterThan(lean.now.social)
  expect(rich.now.finance!.policy).toBe('福祉国家')
  // The balance is an outlay of existing cash, not a new bond issue.
  expect(rich.now.finance!.issued).toBe(0)
  expect(rich.now.reserves).toBeLessThan(
    rich.now.trend * 3 + (rich.now.revenue * 30) / 365.2425,
  )
})

it('spends the same treasury differently under each course', () => {
  const at = (name: Doctrine) => close(3, adopt(name)).now
  const plain = at('均衡財政')
  expect(at('小さな政府').spending).toBeLessThan(at('国土開発').spending)
  expect(at('軍備増強').defense).toBeGreaterThan(plain.defense)
  expect(at('福祉国家').social).toBeGreaterThan(plain.social)
  expect(at('国土開発').infrastructure).toBeGreaterThan(plain.infrastructure)
  expect(at('技術立国').researchLimit).toBeGreaterThanOrEqual(
    plain.researchLimit!,
  )
})

it('moves the income tax at most one point per quarterly review', () => {
  const x = closed()
  adopt('小さな政府')(x)
  const rates = [x.b.nextIncomeRate!]
  for (let i = 0; i < 360; i++) {
    x.f.budget!.reserves = x.f.budget!.trend * 3
    step(x.w)
    rates.push(x.f.budget!.nextIncomeRate!)
  }
  for (let i = 1; i < rates.length; i++)
    expect(Math.abs(rates[i] - rates[i - 1])).toBeLessThanOrEqual(0.01 + 1e-12)
  expect(rates.at(-1)!).toBeLessThan(rates[0])
  expect(rates.at(-1)!).toBeGreaterThanOrEqual(0)
})

it('pays for a tax cut out of the treasury instead of cutting programmes', () => {
  // A year of quarterly steps has taken the rate from 19% down to 15%.
  const lowered = (rate: number) => (x: ReturnType<typeof closed>) => {
    adopt('小さな政府')(x)
    x.b.nextIncomeRate = rate
  }
  const x = close(3, lowered(0.15)),
    y = close(3, lowered(0.19))
  // Procurement is booked on delivery, so only part of it shows at once.
  const forgone = 0.04 * x.now.taxablePayroll!
  expect(x.now.spending - y.now.spending).toBeGreaterThan(0.5 * forgone)
  expect(x.now.spending - y.now.spending).toBeLessThanOrEqual(forgone)
  // Without idle cash the cut is not covered.
  const a = close(0.02, lowered(0.15)),
    b = close(0.02, lowered(0.19))
  expect(a.now.spending).toBeCloseTo(b.now.spending, 3)
})

it('funds a local jobs shortfall even when national unemployment is below 6%', () => {
  const { w, now } = close(3, (x) => {
    adopt('均衡財政')(x)
    const { b0, b1 } = x.w.bases
    x.f.accounts!.gdp = x.b.trend
    b1.ownerId = b0.ownerId
    b1.population = 2000
    // Isolate the allocation of unemployment relief. Otherwise part of
    // this country's social spending also goes to pensioners abroad.
    for (const site of Object.values(x.w.bases))
      if (site.demography)
        site.demography.pensionOrigins = { [site.ownerId]: 1 }
    for (const site of Object.values(x.w.bases))
      if (site.ownerId === b0.ownerId && site.labor)
        Object.assign(site.labor, { unemployed: 0, unemployment: 0 })
    Object.assign(b1.labor!, {
      force: 1000,
      unemployed: 200,
      unemployment: 0.2,
      reference: 0.2,
    })
  })
  const { b0, b1 } = w.bases
  const dt = 30 / YEAR
  const aid = 0.5 * 0.2 * (200 - 60)
  const weight = b1.population + 0.8 * 200
  expect(now.finance!.stimulus * dt).toBeCloseTo(aid)
  expect(b1.transfer!).toBeCloseTo(
    aid + (b0.transfer! / b0.population) * weight,
  )
  const transfers = Object.values(w.bases)
    .filter((b) => b.ownerId === b0.ownerId)
    .reduce((total, b) => total + b.transfer!, 0)
  expect(transfers).toBeCloseTo(now.social * dt)
})

it('redirects only available programme cash above the cap and protects tax cuts', () => {
  const slump = (name: Doctrine, stress = 0) =>
    close(3, (x) => {
      adopt(name)(x)
      x.b.stress = stress
      // The cap applies to the national budget. A shock confined to
      // one city need not exhaust it as regional productivity changes.
      for (const site of Object.values(x.w.bases)) {
        if (site.ownerId !== x.f.id || !site.labor) continue
        site.labor.unemployed = site.labor.force / 2
        site.labor.unemployment = 0.5
      }
    }).now
  const welfare = slump('福祉国家')
  const small = slump('小さな政府')
  expect(small.finance!.stimulus).toBeCloseTo(0.012 * small.trend)
  expect(welfare.finance!.stimulus).toBeGreaterThan(0.012 * welfare.trend)
  expect(welfare.finance!.stimulus).toBeLessThanOrEqual(0.112 * welfare.trend)
  expect(welfare.social).toBeGreaterThanOrEqual(welfare.finance!.stimulus)
  expect(slump('福祉国家', 1).finance!.stimulus).toBe(0)
})

it('matches Zig appropriations, payroll and procurement after the bond auction', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w } = closed()
  const ref = structuredClone(w)
  closeBudget(ref)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  closeBudget(w)
  expect(e.world!.counts[114]).toBe(1)
  expect(e.world!.counts[115]).toBe(1)
  for (const code of [35, 36, 39, 40, 41]) expect(e.world!.counts[code]).toBe(0)
  for (const f of Object.values(w.factions)) {
    expect(f.budget).toEqual(ref.factions[f.id].budget)
    expect(f.insurance).toEqual(ref.factions[f.id].insurance)
    expect(f.priceTerms).toEqual(ref.factions[f.id].priceTerms)
  }
  expect(w.chronicle).toEqual(ref.chronicle)
  expect(w.rngState).toEqual(ref.rngState)
  for (const b of Object.values(w.bases)) {
    expect(b.transfer).toEqual(ref.bases[b.id].transfer)
    expect(b.publicPay).toEqual(ref.bases[b.id].publicPay)
    expect(b.pension).toEqual(ref.bases[b.id].pension)
    expect(b.demography).toEqual(ref.bases[b.id].demography)
    expect(b.plant?.warrant).toEqual(ref.bases[b.id].plant?.warrant)
    expect(b.externalInvestment).toEqual(ref.bases[b.id].externalInvestment)
  }
})
