import type { liveWorld } from '../wasm/live'
import { academic, facultyShare } from './labs'
import type { Workshop } from './plots'
import { serviceDispute } from './servicePlots'
import { incomeRate } from './tax'
import type { Base, Business } from './types'
import { operatingSites } from './workplaces'

type Live = ReturnType<typeof liveWorld>

// Shared sites keep separate operator ledgers. Only those require assignment
// and dispute settlement before the regional market can be cleared.
export function disputeRow(
  rows: number[],
  x: Business,
  prior: number,
  plot?: Workshop,
) {
  if (plot && plot.item >= -1 && plot.lots.length >= 2) {
    const quits = serviceDispute(x, prior, plot)
    rows.push(prior, quits, x.strike ?? 0, 0, 0, 1)
  } else {
    rows.push(
      prior,
      x.arrears ?? 0,
      x.payroll ?? 0,
      x.delinquent ?? 0,
      x.quitRemainder ?? 0,
      0,
    )
  }
}

export function grant(b: Base, name: string) {
  if (!academic(name) || !b.academy) return -1
  const share = facultyShare(b.academy)
  return b.academy.allowance * (name === '研究所' ? 1 - share : share) * 0.87
}

function applyShift(
  x: Business,
  out: Float64Array,
  i: number,
  review: boolean,
) {
  x.quits = out[i]
  x.strike = out[i + 1]
  if (out[i + 2] >= 0) x.quitRemainder = out[i + 2]
  if (review || x.quits) {
    x.workers = out[i + 3]
    x.specialists = out[i + 4]
  }
  if (review || (x.wage ?? 0) !== out[i + 5]) {
    x.wage = out[i + 5]
    x.hours = out[i + 6]
  }
  x.payroll = x.disbursed = out[i + 7]
}

export function renewMarket(live: Live, b: Base) {
  const sites = operatingSites(b)
  const l = b.labor!
  const batch = Math.floor((4096 - 5) / 10)
  let first = 0
  let payroll = 0
  do {
    const end = Math.min(first + batch, sites.length)
    const rows = [
      l.force,
      l.employed,
      l.unemployed,
      b.incomeRate ?? incomeRate,
      payroll,
    ]
    for (let i = first; i < end; i++) {
      const { name, shop: x, plot } = sites[i]
      disputeRow(rows, x, x.workers ?? 0, plot)
      rows.push(x.specialists ?? 0, x.wage ?? 0, x.hours ?? 0, grant(b, name))
    }
    const out = live.run(44, rows, 6 + 8 * (end - first))
    for (let i = first; i < end; i++) {
      const x = sites[i].shop
      x.hired = x.reinvested = 0
      if (x.state !== '閉鎖') x.dismissed = 0
      applyShift(x, out, 6 + 8 * (i - first), false)
      x.departures = x.quits
    }
    l.employed = out[0]
    payroll = out[4]
    first = end
    if (first === sites.length) {
      l.unemployed = out[1]
      l.searching = out[2]
      l.unemployment = out[3]
      l.switches = 0
      l.contractedWorkers = l.paidWorkers = l.employed
      l.payroll = payroll
      l.incomeTax = out[5]
    }
  } while (first < sites.length)
}

export function marketRows(
  b: Base,
  force: number,
  hours: number,
  scale: number,
) {
  const a = b.academy
  return [
    force,
    a?.engineers ?? 0,
    a?.skilled ?? 0,
    a?.scientists ?? 0,
    b.occupations?.secondary ?? 0.65,
    b.labor?.employed ?? 0,
    b.incomeRate ?? incomeRate,
    hours,
    scale,
    b.labor?.force ?? 0,
  ]
}

export function settleMarket(
  live: Live,
  b: Base,
  rows: number[],
  active: Set<string>,
  reference: number,
  automation: number,
) {
  // Never split competing offers into independent markets.
  if (rows.length > 4096) throw Error('雇用市場の事業所数が上限を超えました')
  const out = live.run(43, rows, 8 + 15 * active.size)
  let i = 8
  for (const name of active) {
    const x = b.businesses![name]
    applyShift(x, out, i, true)
    if (x.state !== '閉鎖') x.dismissed = out[i + 8]
    x.exitRemainder = out[i + 9]
    x.trainedLimit = out[i + 10] < 0 ? undefined : out[i + 10]
    x.departures = out[i + 11]
    x.hired = out[i + 12]
    if (out[i + 13] >= 0) x.mobilityFraction = out[i + 13]
    if (out[i + 14] >= 0) x.serviceOffer = out[i + 14]
    i += 15
  }
  b.labor = {
    switches: out[0],
    searching: out[1],
    vacancyRate: out[2],
    contractedWorkers: out[3],
    paidWorkers: out[3],
    force: rows[0],
    employed: out[3],
    reference,
    automation,
    payroll: out[4],
    incomeTax: out[5],
    unemployed: out[6],
    unemployment: out[7],
  }
}
