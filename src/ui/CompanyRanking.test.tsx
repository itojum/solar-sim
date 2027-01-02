import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CompanyRanking, SectorBreakdown } from './CompanyRanking'
import { coldWorld } from '../sim'
import { registerIdentity } from '../sim/companyNames'
import { captureResults, companyRows } from '../sim/companyReports'
import type { Company } from '../sim/companies'
import type { Business } from '../sim/types'

it('reports a rolling twelve closes, retains sales after withdrawal and avoids new transactions', () => {
  const w = coldWorld(1)
  expect(renderToStaticMarkup(<CompanyRanking w={w} />)).toContain(
    'まだ創業していません',
  )
  const b = w.bases.b0
  const f: Company = {
    id: 'co0',
    country: b.ownerId,
    home: b.id,
    specialty: '製鋼所',
    capital: 40,
    cash: 10,
    invested: 30,
    fees: 0,
    received: 0,
    purchases: 1,
    branches: [{ base: b.id, name: '製鋼所', cost: 30, losses: 0 }],
    history: [],
  }
  w.companies = { co0: f }
  registerIdentity(w, f)
  const lot = { owner: f.id, units: 3, sales: 30, result: 6, made: 6 }
  const p = {
    item: 15,
    active: 1,
    streak: 0,
    pledged: 0,
    book: 100,
    last: w.day,
    lots: [lot, { owner: '', units: 7, sales: 70, result: 14, made: 14 }],
  }
  b.plots = { 製鋼所: p }
  b.businesses = {
    製鋼所: { revenue: 100, profit: 20, workers: 100 } as Business,
  }
  for (let m = 1; m <= 13; ++m) {
    w.day += 30
    w.companyDay = p.last = w.day
    lot.sales = m === 1 ? 10 : 30
    captureResults(w, f)
    captureResults(w, f)
  }
  expect(f.cash).toBe(10)
  const a = companyRows(w)[0]
  expect(a.periods).toBe(12)
  expect(a.values).toMatchObject({
    sales: 360,
    operating: 72,
    workers: 30,
    share: 30,
    assets: 40,
  })
  expect(a.values.net).toBeCloseTo(57.6)
  expect(a.values.tax).toBeCloseTo(14.4)
  expect(a.values.interest).toBe(0)
  expect(a.values.fee).toBe(0)
  const restored = structuredClone(w)
  expect(companyRows(restored)).toEqual([a])
  f.branches = []
  expect(companyRows(w)[0].values.sales).toBe(360)
  const html = renderToStaticMarkup(<CompanyRanking w={w} />)
  expect(html).toContain(f.identity!.name)
  expect(html).toMatch(/<thead>.*売上高.*営業損益.*推定純損益.*<\/thead>/)
  expect(html).not.toMatch(/NaN|undefined|Infinity/)
})

function newFirm(): Company {
  return {
    id: 'co1',
    home: 'b0',
    country: 'f0',
    specialty: '製鋼所',
    branches: [],
    cash: 1,
    capital: 1,
    fees: 0,
    received: 0,
    invested: 0,
    purchases: 0,
    history: [],
  }
}

it('separates the original specialty from dominant sales, even after leaving a business line', () => {
  const w = coldWorld(1)
  const f = newFirm()
  w.companies = { [f.id]: f }
  function open(base: string, name: string, sales: number, result: number) {
    const b = w.bases[base]
    f.branches.push({ base, name, cost: 10, losses: 0 })
    ;(b.plots ??= {})[name] = {
      item: name === '製鋼所' ? 15 : -1,
      active: 1,
      last: w.day,
      book: 10,
      pledged: 0,
      streak: 0,
      lots: [{ owner: f.id, units: 10, made: 0, sales, result }],
    }
    ;(b.businesses ??= {})[name] = {
      revenue: sales,
      profit: result,
    } as Business
  }
  open('b0', '製鋼所', 10, 3)
  open('b0', '情報通信', 30, 1)
  open('b1', '情報通信', 50, -5)
  function close() {
    w.companyDay = w.day
    w.bases.b0.plots!.製鋼所.last = w.day
    captureResults(w, f)
    w.day += 30
  }
  close()
  f.branches.splice(1)
  close()
  const row = companyRows(w)[0]
  expect(f.specialty).toBe('製鋼所')
  expect(row.values.margin).toBeCloseTo(2)
  expect(row.sectors.leaders).toEqual(['情報通信'])
  expect(row.sectors.latest).toEqual(['製鋼所'])
  expect(row.sectors.rows[0]).toMatchObject({
    name: '情報通信',
    sales: 80,
    share: 80,
    operating: -4,
    margin: -5,
    latest: 0,
    held: false,
  })
  expect(row.sectors.rows[1].margin).toBeCloseTo(30)
  expect(companyRows(structuredClone(w))[0].sectors).toEqual(row.sectors)
  const html = renderToStaticMarkup(<SectorBreakdown row={row} w={w} />)
  expect(html).toContain('情報通信（保有終了）')
  expect(html).toContain('-5%')
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
  const legacy = structuredClone(w)
  const history = legacy.companies!.co1.reports!.flows
  history[0] = [90, -1, -1, 0]
  const partial = companyRows(legacy)[0]
  expect(partial.values.tax).toBeUndefined()
  expect(partial.values.interest).toBeUndefined()
  expect(partial.values.fee).toBeUndefined()
  expect(partial.sectors.unknown).toBe(90)
  expect(partial.sectors.unknownOperating).toBe(-1)
  expect(partial.sectors.rows[0].share).toBeCloseTo(10)
  expect(partial.sectors.leaders).toEqual([])
  expect(
    renderToStaticMarkup(<SectorBreakdown row={partial} w={w} />),
  ).toContain('内訳不明')
  for (let n = 0; n < 10; n++) close()
  expect(companyRows(w)[0].sectors.rows).toHaveLength(2)
  close()
  expect(companyRows(w)[0].sectors.rows).toHaveLength(1)
  expect(companyRows(w)[0].sectors.leaders).toEqual(['製鋼所'])
  expect(companyRows(w)[0].sectors.unknown).toBe(0)
})

it('shows joint leaders and no margin or leader for zero sales', () => {
  const w = coldWorld(1)
  const f: Company = {
    ...newFirm(),
    reports: {
      day: w.day,
      interest: 0,
      workers: 2,
      specialtySales: 0,
      flows: [
        [
          20,
          0,
          0,
          0,
          {
            商社: { sales: 10, operating: -1 },
            介護: { sales: 10, operating: 1 },
          },
        ],
      ],
    },
  }
  w.companies = { co1: f }
  expect(companyRows(w)[0].sectors.leaders).toEqual(['商社', '介護'])
  f.reports!.flows = [[0, -1, -1, 0, { 商社: { sales: 0, operating: -1 } }]]
  const row = companyRows(w)[0]
  expect(row.sectors.leaders).toEqual([])
  expect(row.sectors.latest).toEqual([])
  expect(row.sectors.rows[0].margin).toBeUndefined()
  expect(row.values.margin).toBeUndefined()
  expect(renderToStaticMarkup(<SectorBreakdown row={row} w={w} />)).not.toMatch(
    /NaN|Infinity|undefined/,
  )
})
