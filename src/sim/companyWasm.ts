import * as jobFields from './workplaceColumns'
import type { Household } from './households'
import type { liveWorld } from '../wasm/live'
import type { Company } from './companies'
import { trustBook } from './companyTrust'
import { corporateRate } from './tax'
import type { Reports } from './companyReports'
import type { Base, Business, World } from './types'

type Run = ReturnType<typeof liveWorld>['run']
const capacity = 4096

// Rule 53 accumulates in acquisition order, before any branch can exit.
function reportInputs(
  run: Run,
  w: World,
  f: Company,
  report: Reports,
  captured: boolean,
) {
  const interest = f.interest ?? 0
  const latest = report.flows.at(-1)
  const input = [
    captured ? (latest?.[0] ?? 0) : 0,
    0,
    0,
    0,
    captured ? report.workers : 0,
    0,
    corporateRate,
    interest,
    report.interest,
    f.capital,
    f.cash,
  ]
  const sectors: Record<string, { sales: number; operating: number }> =
    Object.create(null)
  if (!captured)
    for (const r of f.branches) {
      const b = w.bases[r.base],
        p = b?.plots?.[r.name],
        x = b?.businesses?.[r.name]
      if (!p || !x || p.last !== w.day) continue
      const l = p.lots.find((q) => q.owner === f.id)
      if (!l) continue
      if (input.length + 12 > capacity) {
        const carry = run(53, input, 9)
        input.length = 11
        for (let i = 0; i < 6; i++) input[i] = carry[i]
      }
      const e = l.employer
      input.push(
        l.sales,
        l.result,
        l.weight ?? l.units,
        l.stopped ? 0 : p.active,
        Number(!!e),
        x.profit,
        jobFields.workers(e) ?? jobFields.workers(x) ?? 0,
        Number(jobFields.workers(e) != null),
        Number(r.name === f.specialty),
        Number(r.name === '受託研究' || r.name === '研究所'),
        e?.cost ?? x.cost ?? 0,
        Number(e?.cost != null),
      )
      const s = (sectors[r.name] ??= { sales: 0, operating: 0 })
      s.sales += l.sales
      s.operating += l.result
    }
  return { input, sectors }
}

function saveReport(
  w: World,
  f: Company,
  report: Reports,
  sectors: ReturnType<typeof reportInputs>['sectors'],
  result: Float64Array,
) {
  report.day = w.day
  report.workers = result[4]
  report.specialtySales = result[5]
  report.flows.push([
    result[0],
    result[1],
    result[7],
    result[3],
    sectors,
    result[2],
    result[6],
    0,
  ])
  if (report.flows.length > 12) report.flows.shift()
  report.interest = f.interest ?? 0
}

export function reportCompany(
  run: Run,
  w: World,
  f: Company,
  report: Reports,
  captured: boolean,
) {
  const { input, sectors } = reportInputs(run, w, f, report, captured)
  const result = run(53, input, 9)
  if (!captured) saveReport(w, f, report, sectors, result)
  return result[8]
}

// 12 months × 4 metrics per company. Never split the peer population
// into separate comparison groups merely to fit the Wasm scratch buffer.
export function rateGroup(run: Run, group: Company[]) {
  const limit = Math.floor((capacity - 6) / 48)
  const totals = [0, 0, 0, 0]
  const results: { key: number; largest: number; score: number }[] = []
  const passes = group.length <= limit ? [0] : [1, 2]
  for (const mode of passes) {
    for (let first = 0; first < group.length; first += limit) {
      const end = Math.min(first + limit, group.length)
      const input = [mode, group.length, ...totals]
      for (let i = first; i < end; i++) {
        for (const month of group[i].samples!) input.push(...month)
      }
      const output = run(57, input, mode === 1 ? 4 : 4 + 4 * (end - first))
      if (mode === 1) {
        for (let i = 0; i < 4; i++) totals[i] = output[i]
      } else {
        for (let i = 4; i < output.length; i += 4) {
          results.push({
            key: output[i],
            largest: output[i + 1],
            score: output[i + 2],
          })
        }
      }
    }
  }
  return results
}

function emergencyGroups(b: Base, shop?: Business) {
  if (
    !b.households ||
    b.unmanned ||
    b.status === 'abandoned' ||
    !shop ||
    shop.arrears
  )
    return
  if (b.damage >= 0.25 || b.stock.food < 0.25 * b.reserves.food)
    return b.households.groups
}

function transfer(groups: Household[], payments: Float64Array) {
  for (let i = 0; i < groups.length; i++) {
    const payment = payments[i]
    if (payment < 0) continue
    const g = groups[i]
    g.savings += payment
    g.companyTransfer = (g.companyTransfer ?? 0) + payment
  }
}

function applyAid(f: Company, aid: number, evidence: number) {
  if (aid > 0) trustBook(f).relief += evidence
  f.cash -= aid
  f.lastIncome! -= aid
  f.relief = (f.relief ?? 0) + aid
}

export function emergencyAid(
  run: Run,
  w: World,
  f: Company,
  base: number,
  total: number,
  publicGood: number,
) {
  const input = [base, total, publicGood, 0]
  const recipients: Household[] = []
  let evidence = 0
  function post() {
    if (!recipients.length) return
    const out = run(59, input, 2 + recipients.length)
    transfer(recipients, out.subarray(2))
    input[3] = out[0]
    evidence = out[1]
    input.length = 4
    recipients.length = 0
  }
  for (const r of f.branches) {
    if (!r.remitted) continue
    const b = w.bases[r.base]
    const l = b?.plots?.[r.name]?.lots.find((q) => q.owner === f.id)
    if (!l || l.stopped) continue
    const groups = emergencyGroups(b, l.employer ?? b.businesses?.[r.name])
    if (!groups?.length) continue
    if (input.length + 2 + groups.length > capacity) post()
    input.push(r.remitted, groups.length)
    for (const g of groups) {
      input.push(g.population)
      recipients.push(g)
    }
  }
  post()
  applyAid(f, input[3], evidence)
}
