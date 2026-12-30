import { engine } from '../wasm/engine'
import { reportCompany } from './companyWasm'
import { ownerLot, shareOf, type Lot, type Workshop } from './plots'
import type { Company } from './companies'
import type { Base, Business, World } from './types'
import { corporateTax } from './tax'

// A single period, compressed by business line. Missing sectors on old
// records cannot be reconstructed from today's remaining branches.
type Sector = { sales: number; operating: number }
type Flow = [
  sales: number,
  operating: number,
  net: number,
  research: number,
  sectors?: Record<string, Sector>,
  tax?: number,
  interest?: number,
  fee?: number,
]
export type Reports = {
  day: number
  interest: number
  workers: number
  specialtySales: number
  flows: Flow[]
}

export function openReports(w: World, f: Company): Reports {
  return (f.reports ??= {
    day: w.day,
    interest:
      f.founded != null && f.founded >= w.day - 30 ? 0 : (f.interest ?? 0),
    workers: 0,
    specialtySales: 0,
    flows: [],
  })
}

// The registry identifies an operator by site, activity and company. The
// closing reads these records for reporting, remittance, aid and ratings.
// Only the storage survives between closings. Resolve every reference again,
// including after a replacement that did not change the number of branches.
export type BranchView = {
  b: Base
  p: Workshop | undefined
  x: Business | undefined
  l: Lot | undefined
}
const scratch = new WeakMap<Company, BranchView[]>()
export function resolveBranches(w: World, f: Company) {
  let rows = scratch.get(f)
  if (!rows) scratch.set(f, (rows = []))
  for (let i = 0; i < f.branches.length; i++) {
    const r = f.branches[i]
    const b = w.bases[r.base]
    const p = b?.plots?.[r.name]
    const x = b?.businesses?.[r.name]
    const l = p && ownerLot(p, f.id)
    const row = rows[i]
    if (row) {
      row.b = b
      row.p = p
      row.x = x
      row.l = l
    } else rows.push({ b, p, x, l })
  }
  if (rows.length > f.branches.length) rows.length = f.branches.length
  return rows
}

// Observe ownership before a withdrawal. This is an analytical allocation
// of the shop's existing results and does not post a second cash transfer.
export function captureResults(w: World, f: Company, branches?: BranchView[]) {
  const captured = f.reports?.day === w.day
  if (captured && !engine?.world) return
  const report = openReports(w, f)
  if (engine?.world) return reportCompany(engine.world.run, w, f, report, captured)
  let sales = 0,
    operating = 0,
    taxes = 0,
    research = 0
  const sectors: Record<string, Sector> = Object.create(null)
  report.day = w.day
  report.workers = report.specialtySales = 0
  const rows = branches ?? resolveBranches(w, f)
  for (let i = 0; i < f.branches.length; i++) {
    const r = f.branches[i]
    const { p, x, l } = rows[i]
    if (!p || !x || p.last !== w.day || !l) continue
    const fraction = shareOf(p, l)
    const employer = l.employer
    const sector = (sectors[r.name] ??= { sales: 0, operating: 0 })
    sector.sales += l.sales
    sector.operating += l.result
    sales += l.sales
    operating += l.result
    taxes += employer
      ? corporateTax(l.result)
      : corporateTax(x.profit) * fraction
    report.workers += employer?.workers ?? (x.workers ?? 0) * fraction
    if (r.name === f.specialty) report.specialtySales += l.sales
    if (r.name === '受託研究' || r.name === '研究所')
      research += employer?.cost ?? (x.cost ?? 0) * fraction
  }
  const interest = f.interest ?? 0
  report.flows.push([
    sales,
    operating,
    operating - taxes - (interest - report.interest),
    research,
    sectors,
    taxes,
    interest - report.interest,
    0,
  ])
  if (report.flows.length > 12) report.flows.shift()
  report.interest = interest
}

function leading(sectors: { name: string; sales: number }[]) {
  let max = 0
  for (const s of sectors) max = Math.max(max, s.sales)
  return max > 0
    ? sectors.filter((s) => s.sales === max).map((s) => s.name)
    : []
}

function sectorTotals(f: Company, sales: number) {
  const flows = f.reports?.flows ?? []
  const totals = new Map<string, Sector>()
  let periods = 0,
    unknown = 0,
    unknownOperating = 0
  for (const flow of flows) {
    const sectors = flow[4]
    if (!sectors) {
      unknown += flow[0]
      unknownOperating += flow[1]
      continue
    }
    periods++
    for (const name in sectors) {
      const s = sectors[name]
      const row = totals.get(name)
      if (!row) {
        totals.set(name, { ...s })
        continue
      }
      row.sales += s.sales
      row.operating += s.operating
    }
  }
  const last = flows.at(-1)?.[4]
  const rows = Array.from(totals, ([name, s]) => ({
    ...s,
    name,
    latest: last ? (last[name]?.sales ?? 0) : undefined,
    share: sales > 0 ? (100 * s.sales) / sales : undefined,
    margin: s.sales > 0 ? (100 * s.operating) / s.sales : undefined,
    held: f.branches.some((r) => r.name === name),
  })).sort((a, b) => b.sales - a.sales)
  return {
    rows,
    periods,
    unknown,
    unknownOperating,
    leaders: periods === flows.length ? leading(rows) : [],
    latest: leading(rows.map((s) => ({ name: s.name, sales: s.latest ?? 0 }))),
  }
}

export function companyRows(w: World) {
  const firms = Object.values(w.companies ?? {})
  const interests = new Map<string, number>(),
    space = new Map<string, number>(),
    markets = new Map<string, number>()
  for (const f of firms)
    if (!f.closed && f.stake)
      interests.set(
        f.stake.holder,
        (interests.get(f.stake.holder) ?? 0) + f.stake.paid,
      )
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    if (d.retired || !d.rights) continue
    for (const [key, n] of Object.entries(d.rights.shares)) {
      if (!key.startsWith('company/') || n <= 0) continue
      const id = key.slice(8)
      const value = d.project
        ? (n / 100) *
          Math.max(
            0,
            d.project.construction +
              d.project.reserves -
              (d.habitat?.arrears ?? 0),
          )
        : n
      interests.set(id, (interests.get(id) ?? 0) + value)
      space.set(id, (space.get(id) ?? 0) + 1)
    }
  }
  for (const b of Object.values(w.bases)) {
    for (const name in b.plots) {
      const p = b.plots[name]
      if (p.last !== w.companyDay) continue
      // A lot can have changed hands after the closing. The facility retains
      // its entire revenue, including the cooperative and departed owners.
      markets.set(
        name,
        (markets.get(name) ?? 0) + (b.businesses?.[name]?.revenue ?? 0),
      )
    }
  }
  return firms.map((f) => {
    const periods = f.reports?.flows.length ?? 0
    let sales = 0,
      operating = 0,
      net = 0,
      research = 0,
      tax = 0,
      interest = 0,
      fee = 0,
      detailed = 0,
      assets = f.cash + (interests.get(f.id) ?? 0),
      offworld = space.get(f.id) ?? 0
    for (const flow of f.reports?.flows ?? []) {
      sales += flow[0]
      operating += flow[1]
      net += flow[2]
      research += flow[3]
      if (flow[5] != null && flow[6] != null && flow[7] != null) {
        tax += flow[5]
        interest += flow[6]
        fee += flow[7]
        detailed++
      }
    }
    let debt = f.debt ?? 0
    for (const r of f.branches) {
      debt += r.finance?.balance ?? 0
      const b = w.bases[r.base],
        p = b?.plots?.[r.name],
        stock = p?.accounts?.[f.id]
      const l = p?.lots.find((v) => v.owner === f.id)
      debt += l?.operating?.balance ?? 0
      assets +=
        r.cost +
        (l?.equipment?.value ?? 0) +
        (r.finance?.held ?? 0) +
        (r.working ?? 0) +
        (stock?.value ?? 0) +
        (stock?.transit ?? 0) +
        (l?.employer?.reserves ?? 0)
      if (
        b &&
        (b.bodyId !== 'earth' ||
          b.kind === 'station' ||
          b.ring ||
          r.name === '軌道運営' ||
          r.name === '宇宙輸送')
      )
        offworld++
    }
    const total = markets.get(f.specialty) ?? 0
    const share =
      !f.closed && total > 0 && f.reports?.day === w.companyDay && f.reports
        ? (100 * f.reports.specialtySales) / total
        : undefined
    return {
      f,
      periods,
      sectors: sectorTotals(f, sales),
      values: {
        sales: periods ? sales : undefined,
        operating: periods ? operating : undefined,
        margin: sales > 0 ? (100 * operating) / sales : undefined,
        tax: periods && periods === detailed ? tax : undefined,
        interest: periods && periods === detailed ? interest : undefined,
        fee: periods && periods === detailed ? fee : undefined,
        net: periods ? net : undefined,
        research: periods ? research : undefined,
        assets,
        cash: f.cash,
        debt,
        workers: f.reports?.workers,
        share,
        valuation:
          periods === 12
            ? Math.max(0, assets - debt) + 5 * Math.max(0, net)
            : undefined,
        offworld,
        founded: f.founded,
        score: f.score,
      },
    }
  })
}
