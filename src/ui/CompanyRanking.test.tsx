import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CompanyRanking } from './CompanyRanking'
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
  const restored = structuredClone(w)
  expect(companyRows(restored)).toEqual([a])
  f.branches = []
  expect(companyRows(w)[0].values.sales).toBe(360)
  const html = renderToStaticMarkup(<CompanyRanking w={w} />)
  expect(html).toContain(f.identity!.name)
  expect(html).not.toMatch(/NaN|undefined|Infinity/)
})
