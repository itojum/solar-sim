import { it, expect } from 'vitest'
import { workplaceRange, workplaces } from './workplaces'
import { closeOccupations } from './occupations'
import { WorkplaceIndex } from './workplaceIndex'
import { WorkplaceColumns } from './workplaceColumns'
import { createWorld, coldWorld } from './index'
import {
  recruit,
  renewShifts,
  reconcileWorkforce,
  retrain,
  laborSnapshot,
  workforce,
} from './labor'
import { livingStandard } from './living'
import { closeBudget } from './budget'
import { initializeAccounts } from './accounts'
import { YEAR } from './core'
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

it('clears each Zig job market in one pass and preserves contracts between reviews', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const kind of ['city', 'colony'] as const) {
    setEngine(undefined)
    const ref = coldWorld(2026).bases.b0
    ref.kind = kind
    if (kind === 'colony') {
      ref.population = 2000
      ref.industry = 5
    }
    const actual = structuredClone(ref)
    for (const step of [recruit, recruit, renewShifts, recruit, renewShifts]) {
      for (const b of [ref, actual]) {
        setEngine(b === ref ? undefined : e)
        const water = b.businesses?.浄水施設
        if (water?.wage) {
          water.wage *= 2
          water.arrears = water.payroll
          water.delinquent = 3
        }
        step(b, 1)
      }
      expect(actual.labor).toEqual(ref.labor)
      expect(actual.businesses).toEqual(ref.businesses)
      expect(actual.plots).toEqual(ref.plots)
    }
  }
  expect(e.world!.counts[43]).toBe(6)
  expect(e.world!.counts[44]).toBe(4)
  expect(e.world!.counts[86]).toBe(0)
  expect(e.world!.counts[67]).toBe(4)
  expect(e.world!.counts[68]).toBe(6)
})

it('carries employment and pay across Zig shift batches', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const ref = coldWorld(2026).bases.b0
  recruit(ref, 1)
  const job = ref.businesses!.浄水施設
  for (let i = 0; i < 1050; i++)
    ref.businesses!['job' + i] = {
      ...job,
      workers: 100,
      wage: 0.13 + i / 1000,
      arrears: 20,
      payroll: 20,
      delinquent: 3,
    }
  const actual = structuredClone(ref)
  renewShifts(ref, 1)
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  setEngine(e)
  renewShifts(actual, 1)
  expect(e.world!.counts[85]).toBe(1)
  expect(e.world!.counts[44]).toBe(3)
  expect(actual.labor).toEqual(ref.labor)
  expect(actual.businesses).toEqual(ref.businesses)
})

it('quotes automated jobs, applies course credits and reconciles a shrinking workforce in Zig', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const ref = createWorld(2026).bases.b0
  const water = ref.businesses!.浄水施設
  ref.equipment!.浄水施設.levels.automation = 5
  water.robots = { units: 20, value: 10, share: 0.01 }
  water.openings = (water.workers ?? 0) + 250
  water.turnoverTrend = 20
  water.earningsTrend = -10
  water.newHire = false
  ref.labor!.unemployed = 120
  const actual = structuredClone(ref)
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (const b of [ref, actual]) {
    setEngine(b === ref ? undefined : e)
    retrain(b, 17.25)
    recruit(b, 5)
    reconcileWorkforce(b, Math.floor(b.labor!.force / 2))
  }
  expect(e.world!.counts[69]).toBeGreaterThan(0)
  expect(e.world!.counts[67]).toBe(1)
  expect(actual.academy).toEqual(ref.academy)
  expect(actual.labor).toEqual(ref.labor)
  expect(actual.businesses).toEqual(ref.businesses)
})

it('clears oversized Zig offers without splitting competition for the last worker', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const ref = coldWorld(2026).bases.b0
  ref.kind = 'colony'
  ref.population = 100
  ref.factories = Array.from({ length: 190 }, (_, i) => 'plant' + i)
  const actual = structuredClone(ref)
  recruit(ref, 1)
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  setEngine(e)
  recruit(actual, 1)
  expect(e.world!.counts[86]).toBe(1)
  expect(e.world!.counts[43]).toBe(0)
  expect(actual.labor).toEqual(ref.labor)
  expect(actual.businesses).toEqual(ref.businesses)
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

it('matches ordinary payroll after repeated hiring and a workplace slot replacement', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const other = structuredClone(b)
  const index = new WorkplaceIndex()
  const columns = new WorkplaceColumns()
  index.reconcile([b], columns)
  for (const city of [b, other]) {
    recruit(city, 1)
    renewShifts(city, 1)
  }
  // Keep one new shop unbound while other bids still refer to live columns.
  const replacement = { ...other.businesses!.浄水施設, state: '閉鎖' as const }
  b.businesses!.浄水施設 = { ...replacement }
  other.businesses!.浄水施設 = { ...replacement }
  for (const city of [b, other]) {
    reconcileWorkforce(city)
    recruit(city, 1)
  }
  index.reconcile([b], columns)
  for (const city of [b, other]) recruit(city, 1)
  index.reconcile([], columns)
  expect(b.labor).toStrictEqual(other.labor)
  expect(b.businesses).toStrictEqual(other.businesses)
})

it('preserves tie order and occupations on dense and reordered employment rows', () => {
  const city = coldWorld(2026).bases.b0
  recruit(city, 1)
  const shops = Object.values(city.businesses!)
  for (let i = 0; i < shops.length; i++) {
    const shop = shops[i]
    shop.wage = 2
    shop.workers = 10
    shop.openings = 12
    shop.trainedLimit = 8
    shop.state = i === 2 ? '閉鎖' : '稼働'
  }
  city.labor!.employed = shops.length * 10
  const plain = structuredClone(city)
  const index = new WorkplaceIndex()
  const columns = new WorkplaceColumns()
  index.reconcile([city], columns)
  expect(workplaceRange(workplaces(city.businesses))).toBeDefined()
  for (const b of [city, plain]) {
    reconcileWorkforce(b, shops.length * 10 - 25)
    closeOccupations(b)
  }
  expect(city.labor).toStrictEqual(plain.labor)
  expect(city.occupations).toStrictEqual(plain.occupations)
  for (const b of [city, plain])
    b.businesses = Object.fromEntries(Object.entries(b.businesses!).reverse())
  expect(workplaceRange(workplaces(city.businesses))?.ids).toEqual(
    Uint32Array.from(shops, (_, i) => shops.length - i - 1),
  )
  for (const b of [city, plain]) {
    reconcileWorkforce(b, shops.length * 10 - 28)
    closeOccupations(b)
  }
  index.reconcile([], columns)
  expect(city.labor).toStrictEqual(plain.labor)
  expect(city.occupations).toStrictEqual(plain.occupations)
  expect(city.businesses).toStrictEqual(plain.businesses)
})

it('keeps sparse contract keys in posting order through a wage dispute', () => {
  const city = coldWorld(2026).bases.b0
  recruit(city, 1)
  const shop = city.businesses!.浄水施設
  delete shop.departures
  delete shop.hired
  delete shop.dismissed
  delete shop.quits
  delete shop.quitRemainder
  delete shop.strike
  delete shop.payroll
  shop.arrears = 42
  shop.delinquent = 3
  const plain = structuredClone(city)
  const index = new WorkplaceIndex()
  const columns = new WorkplaceColumns()
  index.reconcile([city], columns)
  for (const b of [city, plain]) {
    renewShifts(b, 1)
    recruit(b, 1)
    renewShifts(b, 1)
  }
  index.reconcile([], columns)
  expect(city.labor).toStrictEqual(plain.labor)
  expect(JSON.stringify(city.businesses) === JSON.stringify(plain.businesses)).toBe(true)
})
