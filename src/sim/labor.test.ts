import { it, expect } from 'vitest'
import { createWorld, coldWorld } from './index'
import {
  recruit,
  reconcileWorkforce,
  laborSnapshot,
  workforce,
} from './labor'
import { livingStandard } from './living'
import { closeBudget } from './budget'
import { initializeAccounts } from './accounts'
import { YEAR } from './core'
import { withWorkplaces } from './workplaces'
import { incomeRate } from './tax'

it('reallocates a finite local workforce to better wage offers', () => {
  const b = coldWorld(2026).bases.b0
  b.population = 2000
  // Only small colonies release staff immediately when shifts change.
  b.kind = 'colony'
  b.industry = 5
  recruit(b, 1)
  const other = structuredClone(b)
  b.businesses!.浄水施設.wage! *= 2
  for (const city of [b, other]) {
    recruit(city, 1)
    let total = 0
    for (const x of Object.values(city.businesses!)) {
      expect(x.workers).toBeLessThanOrEqual(x.openings!)
      expect(Number.isInteger(x.workers)).toBe(true)
      total += x.workers!
    }
    expect(total + city.labor!.unemployed).toBe(960)
    expect(city.labor!.searching).toBeGreaterThan(0)
    expect(city.labor!.unemployed).toBe(city.labor!.searching)
  }
  expect(b.businesses!.浄水施設.workers).toBeGreaterThan(
    other.businesses!.浄水施設.workers!,
  )
})
it('reserves scarce qualifications afresh after a market changes size', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const academy = b.academy!
  for (const scarce of [true, false, true]) {
    academy.skilled = scarce ? 2 : Math.floor(academy.force / 4)
    academy.engineers = scarce ? 1 : Math.floor(academy.force / 8)
    academy.scientists = scarce ? 0 : Math.floor(academy.force / 20)
    for (const x of Object.values(b.businesses!)) {
      x.state = scarce && x !== b.businesses!.製鋼所 ? '休止' : '稼働'
    }
    const fresh = structuredClone(b)
    recruit(b, 1)
    recruit(fresh, 1)
    expect(b.labor).toEqual(fresh.labor)
    expect(b.businesses).toEqual(fresh.businesses)
  }
})
it('tracks layoffs, income and unemployment without clawing back earned wages', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const l = b.labor!,
    payroll = l.payroll,
    score = livingStandard([b])!.score
  l.payroll *= 0.5
  expect(livingStandard([b])!.score).toBeLessThan(score)
  l.payroll = payroll
  for (const x of Object.values(b.businesses!)) x.state = '閉鎖'
  reconcileWorkforce(b)
  expect(l.unemployed).toBe(l.force)
  expect(l.unemployment).toBe(1)
  expect(l.payroll).toBe(payroll)
  expect(livingStandard([b])!.score).toBeLessThan(score)
  recruit(b, 1)
  expect(b.labor!.incomeTax).toBe(0)
})
it('caps employment after a population shock and excludes visitors and robots', () => {
  const b = createWorld(2026).bases.b0
  recruit(b, 1)
  b.population = 351
  b.visitors = 5000
  reconcileWorkforce(b)
  const { adult, mature } = b.demography!
  expect(b.labor!.employed).toBe(
    Math.floor((351 * 0.48 * (adult + mature)) / 0.57),
  )
  b.unmanned = true
  expect(workforce(b)).toBe(0)
  recruit(b, 5)
  expect(b.labor!.payroll).toBe(0)
})
it.each([1, 7])(
  'keeps wage ties in hiring order when cutting %i posts',
  (excess) => {
    const b = coldWorld(2026).bases.b0
    recruit(b, 1)
    const job = b.businesses!.浄水施設
    b.academy = undefined
    b.demography = undefined
    b.population = 200
    const force = workforce(b)
    b.labor!.employed = force + excess
    b.businesses = {
      first: { ...job, wage: 2, workers: force - 10 + excess },
      second: { ...job, wage: 1, workers: 5 },
      third: { ...job, wage: 1, workers: 5 },
    }
    reconcileWorkforce(b)
    expect(b.labor!.employed).toBe(force)
    expect(b.businesses.first.workers).toBe(force - 10 + excess)
    expect(b.businesses.second.workers).toBe(Math.max(0, 5 - excess))
    expect(b.businesses.third.workers).toBe(Math.min(5, 10 - excess))
  },
)
it('posts payroll taxes once per owner and records historical employment', () => {
  const w = coldWorld(2026)
  initializeAccounts(w)
  const b = w.bases.b0
  recruit(b, 1)
  const payroll = Object.values(b.businesses!).reduce(
    (s, x) => s + x.workers! * x.wage!,
    0,
  )
  closeBudget(w)
  expect(w.factions[b.ownerId].budget!.income).toBeCloseTo(
    (payroll * incomeRate * YEAR) / 30,
  )
  const history = laborSnapshot(w)
  expect(history[b.ownerId]).toEqual(history[b.id])
  expect(history[b.bodyId]).toEqual(history[b.id])
  b.ownerId = 'new'
  expect(history.new).toBeUndefined()
  expect(laborSnapshot(w).new).toEqual(history[b.id])
})

it('shares local automation gains more strongly when workers can switch jobs', () => {
  const city = createWorld(2026).bases.b0
  const offer = (level: number, unemployment: number, vacancyRate: number) => {
    const b = structuredClone(city)
    // Only water treatment uses the upgraded equipment. Observe an unrelated
    // employer to exclude the plant's own productivity and staffing changes.
    for (const job of Object.values(b.businesses!)) job.workers = 0
    b.businesses!.浄水施設.workers = 100
    b.equipment!.浄水施設.levels.automation = level
    b.labor!.unemployment = unemployment
    b.labor!.vacancyRate = vacancyRate
    const job = b.businesses!.農場
    job.wage = 0
    recruit(b, 1)
    return job.wage! / job.hours!
  }
  const gain = (u: number, v: number) => offer(5, u, v) / offer(1, u, v)
  expect(gain(0, 0.15)).toBeGreaterThan(gain(0, 0))
  expect(gain(0, 0)).toBeGreaterThan(gain(0.02, 0.15))
  expect(gain(0.02, 0.15)).toBeCloseTo(gain(0.02, 0))
  expect(gain(0, 0.15)).toBeCloseTo(gain(0, 0.6))
})

it('retains enterprise order after a same-size factory replacement', () => {
  const b = coldWorld(2026).bases.b0
  b.factories = ['製鋼所', 'ガラス工場']
  recruit(b, 1)
  b.factories.splice(0, 2, 'ガラス工場', 'アルミ合金工場')
  const fresh = structuredClone(b)
  recruit(b, 1)
  recruit(fresh, 1)
  expect(b.labor).toEqual(fresh.labor)
  expect(b.businesses).toEqual(fresh.businesses)
})

it('refreshes inactive jobs on every review and follows replacement shops', () => {
  const b = coldWorld(2026).bases.b0
  b.factories = ['製鋼所']
  recruit(b, 1)
  b.factories = []
  recruit(b, 1)
  const books = b.businesses!
  const old = books.製鋼所
  old.workers = 3
  recruit(b, 1)
  expect(old.departures).toBe(3)
  expect(old.workers).toBe(0)
  old.workers = 5
  books.製鋼所 = { ...old, workers: 7, payroll: 14 }
  recruit(b, 1)
  expect(books.製鋼所).toMatchObject({ departures: 7, workers: 0, payroll: 0 })
  expect(old.workers).toBe(5)
  b.factories.push('製鋼所')
  const fresh = structuredClone(b)
  recruit(b, 1)
  recruit(fresh, 1)
  expect(b.labor).toEqual(fresh.labor)
  expect(b.businesses).toEqual(fresh.businesses)
})

it('clears a replaced inactive business even with an unchanged list of vacancies', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const books = b.businesses!
  books.旧工場 = { ...books.浄水施設, workers: 10 }
  recruit(b, 1)
  expect(books.旧工場.workers).toBe(0)
  books.旧工場 = { ...books.旧工場, workers: 4 }
  recruit(b, 1)
  expect(books.旧工場.workers).toBe(0)
  expect(books.旧工場.departures).toBe(4)
})

it('refreshes the tools and employer behind an unchanged job roster', () => {
  const b = createWorld(2026).bases.b0
  const review = () => withWorkplaces(() => recruit(b, 1))
  review()
  const name = '製鋼所'
  const gear = b.equipment![name]
  b.equipment![name] = { ...gear, tools: 0 }
  for (let i = 0; i < 2; i++) {
    if (i) b.businesses![name] = { ...b.businesses![name], wage: 0.7 }
    const fresh = structuredClone(b)
    review()
    recruit(fresh, 1)
    expect(b.labor).toEqual(fresh.labor)
    expect(b.businesses).toEqual(fresh.businesses)
  }
})

it('scales the cost of living band with contract prices', () => {
  const original = createWorld(168).bases.b0
  const offer = (priceIndex: number) => {
    const b = structuredClone(original)
    b.plant!.price = b.plant!.price.map(p => p * 1000)
    recruit(b, 1, undefined, { day: 30, emergency: true, priceIndex })
    return b.labor!.reference!
  }
  expect(offer(10)).toBeCloseTo(10 * offer(1), 8)
})
