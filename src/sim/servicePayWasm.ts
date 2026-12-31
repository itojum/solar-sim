import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { completeValues, valuesOf } from './companyValues'
import { startEmployer, employerObserver } from './servicePlots'
import { operatingSites } from './workplaces'
import { incomeRate } from './tax'
import type { Workshop } from './plots'
import type { Base, Business, World } from './types'

type Live = ReturnType<typeof liveWorld>
export type SharedShop = {
  p: Workshop
  x: Business
  offset?: number
  prior?: number
}
type Site = { b?: Base; shops: SharedShop[] }
const wages = 0,
  resync = 1,
  dispute = 2,
  capacity = 3
const siteWords = 9,
  shopWords = 18,
  lotWords = 36

function size(sites: Site[]) {
  let words = 0
  for (const { shops } of sites) {
    words += siteWords
    for (const { p } of shops) words += shopWords + p.lots.length * lotWords
  }
  return words
}

function write(
  d: Float64Array,
  sites: Site[],
  mode: number,
  w?: World,
  companies = w?.companies,
) {
  let k = 0
  for (const { b, shops } of sites) {
    const labor = b?.labor
    d.set(
      [
        shops.length,
        labor?.payroll ?? 0,
        labor?.incomeTax ?? NaN,
        b?.incomeRate ?? incomeRate,
        (b && w?.factions[b.ownerId]?.budget?.finance?.inflation) ?? 0.02,
        labor?.unemployment ?? 0.05,
        labor?.vacancyRate ?? 0,
        b?.welfare ?? 0.8,
        mode,
      ],
      k,
    )
    k += siteWords
    for (const { p, x, offset, prior } of shops) {
      d.set(
        [
          p.lots.length,
          prior ?? jobFields.workers(x) ?? 0,
          jobFields.payroll(x) ?? 0,
          +(jobFields.state(x) === '閉鎖'),
          x.reserves,
          x.arrears ?? 0,
          x.delinquent ?? 0,
          x.customerFunds ?? 0,
          x.merchantDue ?? 0,
          x.advanced ?? 0,
          x.float ?? 0,
          p.sharedBridge ?? 0,
          jobFields.hours(x) ?? 40,
          0,
          p.item,
          offset ?? 0,
          jobFields.trainedLimit(x) ?? Infinity,
          0,
        ],
        k,
      )
      k += shopWords
      for (const l of p.lots) {
        const e = l.employer,
          f = companies?.[l.owner],
          v = f?.values
        d.set(
          [
            l.units,
            l.weight ?? l.units,
            +!!l.stopped,
            +!l.owner,
            l.result,
            l.equipment?.lines ?? 0,
            l.premium ?? 0,
            +!!e,
            e?.reserves ?? 0,
            e?.arrears ?? 0,
            e?.delinquent ?? 0,
            jobFields.workers(e) ?? 0,
            e?.payroll ?? 0,
            e?.advanced ?? 0,
            e?.customerFunds ?? 0,
            e?.merchantDue ?? 0,
            e?.float ?? 0,
            e?.capacity ?? 0,
            +!!(e?.wageClaim || e?.subsidy || jobFields.state(e) === '閉鎖'),
            +!!(f && !f.closed),
            +!!(f?.overdue || f?.defaulted),
            v?.sharing ?? 50,
            v?.expansion ?? 50,
            v?.publicGood ?? 50,
            f?.trust?.score ?? 50,
            f && w ? completeValues(w.seed, f.id, v).sharing : 0,
            0,
            e?.quitRemainder ?? 0,
            e?.strike ?? 0,
            0,
            0,
          ],
          k,
        )
        k += lotWords
      }
    }
  }
}

function post(d: Float64Array, sites: Site[], mode: number, w?: World) {
  const observe = w && employerObserver(w)
  let k = 0
  for (const { b, shops } of sites) {
    if (mode === wages && b?.labor) {
      b.labor.payroll = d[k + 1]
      if (!Number.isNaN(d[k + 2])) b.labor.incomeTax = d[k + 2]
    }
    k += siteWords
    for (const { p, x } of shops) {
      const active = d[k + 17]
      const hires = observe && d[k + 13] ? ([] as number[]) : undefined
      if (mode === wages && active) jobFields.setPay(x, 'payroll', jobFields.setPay(x, 'disbursed', d[k + 2]))
      k += shopWords
      for (const l of p.lots) {
        const at = k
        k += lotWords
        if (!active) {
          l.premium = undefined
          continue
        }
        const e = (l.employer ??= startEmployer())
        e.reserves = d[at + 8]
        if (e.arrears != null || d[at + 9]) e.arrears = d[at + 9]
        if (e.delinquent != null || !e.arrears || d[at + 10])
          e.delinquent = d[at + 10]
        jobFields.setWorkers(e, d[at + 11])
        if (mode === dispute) {
          e.quitRemainder = d[at + 27]
          e.strike = d[at + 28]
          e.quits = d[at + 29]
        } else if (mode === capacity) e.staffOnDuty = d[at + 30]
        else {
          e.payroll = d[at + 12]
          if (mode === wages) {
            l.premium = Number.isNaN(d[at + 6]) ? undefined : d[at + 6]
            if (l.premium != null && w) valuesOf(w.seed, w.companies![l.owner])
            hires?.push(d[at + 26])
          }
        }
      }
      if (hires) observe!(p.lots, hires)
    }
  }
}

// One wage round for all regions, after recruiting and before financing.
export function payWorkplaces(live: Live, w: World, areas: Base[][]) {
  if (!w.companies) return
  const sites: Site[] = []
  for (const area of areas)
    for (const b of area) {
      if (!b.labor) continue
      const shops: SharedShop[] = []
      for (const { plot: p, shop: x } of operatingSites(b)) {
        if (p && p.item >= -1 && p.lots.length >= 2) shops.push({ p, x })
      }
      if (shops.length) sites.push({ b, shops })
    }
  if (!sites.length) return
  const d = live.ledger(201, size(sites), (d) => write(d, sites, wages, w))
  post(d, sites, wages, w)
}

export function syncPayroll(live: Live, p: Workshop, x: Business) {
  const sites = [{ shops: [{ p, x }] }]
  const d = live.ledger(201, size(sites), (d) => write(d, sites, resync))
  post(d, sites, resync)
}

// Append the shared employers to the ordinary job market. Disputes alter
// strike, hiring delay and reputation before Zig compares the offers.
export function sharedMarket(
  live: Live,
  shops: SharedShop[],
  rows: number[],
  result: number,
  companies?: World['companies'],
  review = false,
) {
  const sites = [{ shops }]
  const start = review ? 2 : 3
  const end =
    start + rows.length + result + (review ? 10 + 36 * ((result - 8) / 18) : 0)
  const d = live.ledger(202, end + size(sites), (d) => {
    d[0] = end
    d[1] = +review
    if (!review) d[2] = rows.length
    d.set(rows, start)
    write(d.subarray(end), sites, dispute, undefined, companies)
  })
  post(d.subarray(end), sites, dispute)
  return d.subarray(start + rows.length, start + rows.length + result)
}

export function sharedNetwork(
  live: Live,
  shops: SharedShop[],
  words: number,
  fill: (r: Float64Array) => void,
) {
  if (!shops.length) return live.ledger(168, words, fill)
  const sites = [{ shops }]
  const end = 1 + words
  const d = live.ledger(203, end + size(sites), (d) => {
    d[0] = end
    fill(d.subarray(1, end))
    write(d.subarray(end), sites, capacity)
  })
  post(d.subarray(end), sites, capacity)
  return d.subarray(1, end)
}

export type OperatingShop = SharedShop & { b: Base; name: string }

// Loan book entries share an exposure slot by (lender, company). The
// cooperative has a per-loan limit and never draws on a company's room.
export function fundWorkplaces(live: Live, w: World, shops: OperatingShop[]) {
  if (!shops.length) return
  const lenders = new Map<
    string,
    { index: number; owners: Map<string, number> }
  >()
  let count = 0
  for (const shop of shops) {
    const id = shop.b.ownerId
    let lender = lenders.get(id)
    if (!lender)
      lenders.set(id, (lender = { index: lenders.size, owners: new Map() }))
    shop.offset = lender.index
    for (const l of shop.p.lots)
      if (l.owner && !lender.owners.has(l.owner))
        lender.owners.set(l.owner, count++)
  }
  const loans: number[] = []
  for (const [id, { owners }] of lenders) {
    for (const l of w.factions[id].bank!.book) {
      const owner = l.company ?? l.branch?.owner ?? l.operator?.owner
      const i = owner ? owners.get(owner) : undefined
      if (i != null) loans.push(i, l.balance)
    }
  }
  const n = lenders.size
  const first = 3 + 11 * n + count + loans.length
  const sites = [{ shops }]
  const d = live.ledger(207, first + size(sites), (d) => {
    d.set([n, count, loans.length / 2])
    for (const [id, { index }] of lenders) {
      const f = w.factions[id],
        bank = f.bank!,
        budget = f.budget
      d.set(
        [
          1,
          bank.cash,
          bank.deposits,
          bank.equity,
          bank.loans,
          bank.rate,
          bank.funding ?? 0,
          budget?.finance?.cash ?? 0,
          budget?.finance ? budget.trend : 0,
          0,
        ],
        3 + 10 * index,
      )
      d[3 + 10 * n + index] = bank.stress
    }
    d.set(loans, 3 + 11 * n + count)
    write(d.subarray(first), sites, resync)
    let k = first + siteWords
    for (const { p, b } of shops) {
      const owners = lenders.get(b.ownerId)!.owners
      k += shopWords
      for (const l of p.lots) {
        const c = w.companies?.[l.owner],
          e = l.employer
        const locked = !!(
          l.operating ||
          e?.badDebt ||
          jobFields.state(e) === '閉鎖' ||
          (l.owner && (!c || c.closed || c.defaulted || c.overdue))
        )
        d.set(
          [
            owners.get(l.owner) ?? count,
            l.sales,
            p.accounts?.[l.owner]?.inputCost ?? 0,
            e?.stockChange ?? 0,
            +locked,
          ],
          k + 31,
        )
        k += lotWords
      }
    }
  })
  post(d.subarray(first), sites, resync)
  for (const [id, { index }] of lenders) {
    const f = w.factions[id],
      bank = f.bank!
    const k = 3 + 10 * index
    bank.cash = d[k + 1]
    bank.loans = d[k + 4]
    if (d[k + 9]) {
      bank.funding = d[k + 6]
      f.budget!.finance!.cash = d[k + 7]
    }
  }
  let k = first + siteWords
  for (const { p, b, x, name } of shops) {
    x.reserves = d[k + 4]
    const f = w.factions[b.ownerId],
      rate = d[k + 16]
    k += shopWords
    for (const l of p.lots) {
      const paid = d[k + 26]
      k += lotWords
      if (!paid) continue
      f.bank!.book.push({
        name: '運転 ' + (l.owner || '組合') + ' ' + name,
        base: b.id,
        principal: paid,
        balance: paid,
        rate,
        missed: 0,
        stake: 0,
        age: 0,
        operator: { owner: l.owner, activity: name },
        term: 4,
      })
      l.operating = { lender: f.id, balance: paid, missed: 0 }
      l.employer!.advanced = paid
    }
  }
}
