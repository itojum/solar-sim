import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { withdraw, note, type Company } from './companies'
import { cooperativeOwner } from './branchCash'
import { releaseMissingBranch } from './companyRightsWasm'
import { trustBook } from './companyTrust'
import { valuesOf } from './companyValues'
import { openReports } from './companyReports'
import { frontier, siteAccess } from './companyAccessWasm'
import { corporateRate } from './tax'
import { START_DAY } from './core'
import type { Workshop } from './plots'
import type { Household } from './households'
import type { Business, World } from './types'

type Live = ReturnType<typeof liveWorld>
type Resume = { cursor: number; fee: number; released: number; sold: boolean }
const firmWidth = 49,
  branchWidth = 68

// Shared tables precede the variable-length firm records in enterprise.zig.
// The same employer or workshop can occur on both sides of a posting.
function prepare(
  live: Live,
  w: World,
  active: Company[],
  first: number,
  resume?: Resume,
) {
  const cash = [0],
    plots: number[] = [],
    people: number[] = [],
    rows: number[] = []
  const accounts = new Map<Business, number>(),
    shops = new Map<Workshop, number>(),
    households = new Map<Household[], number>()
  function fund(x?: Business) {
    if (!x) return 0
    let i = accounts.get(x)
    if (i === undefined) accounts.set(x, (i = cash.push(x.reserves) - 1))
    return i
  }
  function plot(p: Workshop, x?: Business) {
    let i = shops.get(p)
    if (i === undefined) {
      shops.set(p, (i = plots.length))
      plots.push(p.active, p.installed ?? NaN, x?.expansion ?? 0, p.lots.length)
      for (const l of p.lots)
        plots.push(
          l.units,
          l.equipment?.lines ?? 0,
          l.weight ?? NaN,
          Number(!!l.stopped),
        )
    }
    return i
  }
  function group(groups?: Household[]) {
    if (!groups) return 0
    let i = households.get(groups)
    if (i === undefined) {
      households.set(groups, (i = people.length / 3))
      for (const g of groups)
        people.push(g.population, g.savings, g.companyTransfer ?? NaN)
    }
    return i
  }
  const records: {
    f: Company
    offset: number
    sectors: Map<string, number>
    captured: boolean
    cursor: number
  }[] = []
  for (let index = first; index < active.length; index++) {
    const f = active[index],
      carry = index === first ? resume : undefined
    const home = w.bases[f.home],
      origin = home?.businesses?.[f.specialty],
      coop =
        origin &&
        cooperativeOwner(w.bases[f.home].plots?.[f.specialty])?.employer
    const captured = f.reports?.day === w.day,
      report = openReports(w, f),
      latest = report.flows.at(-1),
      t = f.trust,
      v = valuesOf(w.seed, f)
    const orbital =
      !f.branches.length &&
      !carry?.sold &&
      Object.values(w.orbitalDepots ?? {}).some(
        (d) => d.rights?.shares['company/' + f.id],
      )
    const offset = rows.length,
      sectors = new Map<string, number>(),
      cursor = carry?.cursor ?? f.branches.length
    records.push({ f, offset, sectors, captured, cursor })
    rows.push(
      f.branches.length,
      0,
      fund(origin),
      fund(coop),
      f.cash,
      f.received,
      carry ? (f.lastIncome ?? 0) : 0,
      f.capital,
      f.debt ?? 0,
      +!!(f.overdue || f.defaulted),
      v.publicGood,
      f.interest ?? 0,
      report.interest,
      +captured,
      captured ? (latest?.[0] ?? 0) : 0,
      captured ? report.workers : 0,
      captured ? (latest?.[2] ?? 0) : 0,
      carry?.fee ?? 0,
      f.fees,
      f.distributed ?? 0,
      f.relief ?? 0,
      +!!t,
      t?.score ?? 50,
      t?.unpaid ?? 0,
      t?.paid ?? 0,
      t?.relief ?? 0,
      t?.supplied ?? 0,
      t?.missed ?? 0,
      t?.fulfilled ?? 0,
      0,
      cursor,
      +!carry,
      0,
      0,
      0,
      0,
      0,
      0,
      +orbital,
      carry?.released ?? 0,
      +(jobFields.state(origin) === '閉鎖'),
      +!!w.factions[f.country]?.mergedInto,
      ...siteAccess(w, f.country, home),
    )
    let interrupt = orbital
    for (const r of f.branches) {
      const b = w.bases[r.base],
        p = b?.plots?.[r.name],
        x = b?.businesses?.[r.name],
        lot = p?.lots.findIndex((l) => l.owner === f.id) ?? -1,
        l = p?.lots[lot]
      if (!l || !p) {
        const at = rows.length
        rows.push(...Array(branchWidth).fill(0))
        rows[at + 3] = -1
        interrupt = true
        continue
      }
      const current = !!x && p.last === w.day
      if (!current || r.defaulted || r.losses >= 11) interrupt = true
      const e = l.employer,
        staff = e ?? x
      if (!captured && current && !sectors.has(r.name))
        sectors.set(r.name, sectors.size)
      const groups = b.households?.groups
      rows.push(
        fund(x),
        fund(e),
        plot(p, x),
        lot,
        sectors.get(r.name) ?? 0,
        +(r.name === f.specialty),
        +(r.name === '受託研究' || r.name === '研究所'),
        jobFields.workers(e) ?? jobFields.workers(x) ?? 0,
        +(jobFields.workers(e) != null),
        e?.cost ?? x?.cost ?? 0,
        +(e?.cost != null),
        group(groups),
        groups?.length ?? 0,
        r.remitted ?? 0,
        0,
        0,
      )
      rows.push(
        Number(current),
        +(jobFields.state(x) !== '閉鎖'),
        Number(!!l.stopped),
        l.result,
        l.units,
        r.due ?? 0,
        r.working ?? 0,
        r.finance?.next ?? 0,
        r.finance?.held ?? 0,
        Number(!!r.defaulted),
        Number(!!(r.finance?.missed || l.operating?.missed)),
        Number(!!(l.employer?.arrears ?? x?.arrears)),
        r.losses,
        r.cost,
        x?.profit ?? 0,
        Number(!!l.employer),
        p.sharedBridge ?? 0,
        Number(!!staff?.arrears),
        jobFields.disbursed(staff) ?? 0,
        0, // shortage is determined from stock and target in Zig
        l.made,
        l.sales,
      )
      funds(rows, x)
      funds(rows, staff)
      rows.push(
        ...siteAccess(w, f.country, b),
        p.item,
        b.plant?.stock[p.item] ?? 0,
        b.plant?.target[p.item] ?? 0,
        b.damage,
        b.stock.food,
        b.reserves.food,
        +!!b.unmanned,
      )
    }
    rows[offset + 1] = sectors.size
    for (let i = 0; i < sectors.size; i++) rows.push(0, 0)
    if (interrupt) break
  }
  const begin = 5 + cash.length + plots.length + people.length
  const data = live.ledger(184, begin + rows.length, (d) => {
    d.set([
      cash.length,
      plots.length,
      people.length / 3,
      +((w.day - START_DAY) % 90 === 0),
      corporateRate,
    ])
    d.set(cash, 5)
    d.set(plots, 5 + cash.length)
    d.set(people, 5 + cash.length + plots.length)
    d.set(rows, begin)
  })
  for (const [x, i] of accounts) x.reserves = data[5 + i]
  for (const [p, i] of shops) {
    let k = 5 + cash.length + i
    p.active = data[k]
    if (!Number.isNaN(data[k + 1])) p.installed = data[k + 1]
    for (const l of p.lots) {
      k += 4
      if (!Number.isNaN(data[k + 2])) l.weight = data[k + 2]
      else if (l.weight !== undefined) l.weight = undefined
    }
  }
  for (const [groups, i] of households) {
    let k = 5 + cash.length + plots.length + i * 3
    for (const g of groups) {
      g.savings = data[k + 1]
      if (!Number.isNaN(data[k + 2])) g.companyTransfer = data[k + 2]
      k += 3
    }
  }
  return { records, output: data.subarray(begin) }
}
function funds(input: number[], x?: Business) {
  input.push(
    x?.reserves ?? 0,
    jobFields.payroll(x) ?? 0,
    x?.capacity ?? 0,
    x?.customerFunds ?? 0,
    x?.merchantDue ?? 0,
    x?.advanced ?? 0,
    x?.float ?? 0,
    Number(!!(x?.arrears || x?.wageClaim || x?.subsidy || jobFields.state(x) === '閉鎖')),
  )
}

// Flush the shared books before any transfer of ownership. A second ledger
// invalidates the view, so only the branch cursor and accrued fee survive.
export function closeEnterprises(
  live: Live,
  w: World,
  firms: Company[],
  counts: Record<string, number>,
) {
  const active = Object.values(w.companies ?? {}).filter((f) => !f.closed)
  let first = 0,
    resume: Resume | undefined
  while (first < active.length) {
    const { records, output } = prepare(live, w, active, first, resume)
    for (const { f, offset, sectors, captured, cursor } of records) {
      const d = output.subarray(offset),
        state = d[29],
        next = d[30],
        report = f.reports!
      if (!captured) {
        const byName: Record<string, { sales: number; operating: number }> =
          Object.create(null)
        for (const [name, i] of sectors) {
          const k = firmWidth + branchWidth * f.branches.length + 2 * i
          byName[name] = { sales: d[k], operating: d[k + 1] }
        }
        report.day = w.day
        report.workers = d[15]
        report.specialtySales = d[36]
        report.flows.push([d[14], d[33], d[16], d[35], byName, d[34], d[37], 0])
        if (report.flows.length > 12) report.flows.shift()
        report.interest = f.interest ?? 0
      }
      f.cash = d[4]
      f.received = d[5]
      f.lastIncome = d[6]
      f.fees = d[18]
      if (d[2] && !state) f.distributed = d[19]
      if (d[32]) f.relief = d[20]
      if (d[21]) {
        const t = trustBook(f)
        t.score = d[22]
        t.unpaid = d[23]
        t.paid = d[24]
        t.relief = d[25]
        t.supplied = d[26]
        t.missed = d[27]
        t.fulfilled = d[28]
      }
      for (let i = cursor - 1; i >= next; i--) {
        if (state === 1 && i === next) break
        const k = firmWidth + i * branchWidth,
          r = f.branches[i]
        r.remitted = d[k + 13]
        if (d[k + 14]) {
          r.due = d[k + 21]
          if (d[k + 22] !== (r.working ?? 0)) r.working = d[k + 22]
          if (r.finance) r.finance.held = d[k + 24]
        }
        r.losses = d[k + 28]
        if (!(state === 2 && i === next)) {
          const p = w.bases[r.base].plots![r.name]
          p.lots[d[k + 3]].stopped = !!d[k + 18]
        }
      }
      if (state) {
        resume = { cursor: next, fee: d[17], sold: state === 3, released: 0 }
        const r = f.branches[next]
        if (state === 1) {
          resume.released = releaseMissingBranch(live, w, f, r)
          f.branches.splice(next, 1)
        } else if (state === 2) {
          const b = w.bases[r.base],
            p = b.plots![r.name],
            k = firmWidth + branchWidth * next
          withdraw(w, f, next, b, p, p.lots[d[k + 3]], d[k + 15])
        } else liquidate(live, w, f)
        break
      }
      const latest = report.flows.at(-1)
      if (latest) {
        latest[7] = d[17]
        latest[2] = d[16]
      }
      if (!f.branches.length) {
        f.closed = w.day
        note(w, f, w.bases[f.home], '清算')
      }
      if (f.closed) {
        delete f.samples
        delete f.score
      } else {
        firms.push(f)
        counts[f.home] = (counts[f.home] ?? 0) + 1
      }
      first++
      resume = undefined
    }
  }
}

function liquidate(live: Live, w: World, f: Company) {
  const from = 'company/' + f.id
  const accounts = new Map<string, number>(),
    buyers: number[] = [],
    losses: number[] = [],
    rows: number[] = []
  const depots: {
    shares: Record<string, number>
    keys: string[]
    offset: number
  }[] = []
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    const shares = d.rights?.shares,
      n = shares?.[from]
    if (!shares || !n) continue
    const keys: string[] = [],
      offset = rows.length
    depots.push({ shares, keys, offset })
    rows.push(
      n,
      +!!d.project,
      d.project?.reserves ?? 0,
      d.habitat?.arrears ?? 0,
      d.project?.construction ?? 0,
      d.colony?.lastMargin ?? 0,
      0,
      -1,
      +(w.orbitalDepots?.[d.builderId] === d),
      +!!d.retired,
      +!!w.factions[d.governorId],
      +!!w.factions[f.country],
      ...frontier(w, f.country, d.governorId),
    )
    for (const key of [
      ...Object.keys(shares).filter((k) => k.startsWith('company/')),
      'state/' + d.ownerId,
    ]) {
      const [kind, id] = key.split('/')
      const buyer = kind === 'company' ? w.companies?.[id] : undefined
      const budget = w.factions[id]?.budget
      if (kind === 'company' ? !buyer : !budget) continue
      const country = buyer?.country ?? id
      let i = accounts.get(key)
      if (i === undefined) {
        accounts.set(key, (i = accounts.size))
        buyers.push(
          +!!buyer,
          buyer?.cash ?? budget!.reserves,
          buyer?.capital ?? 0,
          buyer?.debt ?? 0,
          buyer?.invested ?? 0,
          buyer?.orbitPaid ?? 0,
          0,
          +(buyer?.closed !== undefined),
          +!!buyer?.overdue,
          +!!buyer?.defaulted,
          losses.length,
          buyer?.branches.length ?? 0,
          +(key === from),
          +!!w.factions[country],
        )
        if (buyer) for (const r of buyer.branches) losses.push(r.losses)
      }
      keys.push(key)
      rows.push(i, shares[key] ?? 0, ...frontier(w, country, d.governorId))
    }
    rows[offset + 6] = keys.length
  }
  const start = 5 + buyers.length + losses.length
  const a = live.ledger(185, start + rows.length, (d) => {
    d.set([
      f.cash,
      f.received,
      f.orbitReceived ?? 0,
      accounts.size,
      losses.length,
    ])
    d.set(buyers, 5)
    d.set(losses, 5 + buyers.length)
    d.set(rows, start)
  })
  for (const [key, i] of accounts) {
    const k = 5 + 14 * i
    if (!a[k + 6]) continue
    const id = key.split('/')[1]
    if (a[k]) {
      const buyer = w.companies![id]
      buyer.cash = a[k + 1]
      buyer.invested = a[k + 4]
      buyer.orbitPaid = a[k + 5]
    } else w.factions[id].budget!.reserves = a[k + 1]
  }
  for (const { shares, keys, offset } of depots) {
    const k = start + offset,
      i = a[k + 7]
    shares[from] = 0
    if (i < 0) shares['estate/' + f.id] = a[k]
    else {
      shares[keys[i]] = a[k + 17 + 6 * i]
      f.cash = a[0]
      f.received = a[1]
      f.orbitReceived = a[2]
    }
  }
}
