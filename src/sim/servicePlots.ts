import * as jobFields from './workplaceColumns'
import { branchRow } from './branchLedger'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { syncPayroll } from './servicePayWasm'
import { beginPlots, type PlotBatch } from './plotWasm'
import { applicantShares, hiringCapacity } from './employerChoice'
import { trackEntry } from './entry'
import { settleCash, repayArrears, dischargeWages } from './business'
import { dispute } from './employment'
import { services, type Service } from './services'
import type { Base, Business, World } from './types'
import { cooperative } from './plotRecords'
import type { Lot, Workshop } from './plots'

// These are subledgers: x.reserves and x.arrears already include their sums.
// Do not add them to the balance sheet a second time. Only the physical
// site has a workplace row. Lot employers keep their own ordinary fields.
export type Employer = Business & { staffOnDuty: number }
type Operator = Lot & { employer?: Employer }

export function startEmployer(): Employer {
  const employer: Employer = {
    staffOnDuty: 0,
    state: '稼働',
    reason: '',
    rate: 1,
    reserves: 0,
    profit: 0,
    losses: 0,
    arrears: NaN,
    delinquent: 0,
    workers: 0,
    payroll: 0,
  }
  employer.arrears = 0
  return employer
}

// Outside financing, repayments, equipment orders and the previous closing's
// transfers to headquarters change the site's ledger between paydays.
// Preserve the differences between employers. New stakes receive their
// portion of cash, never an existing wage claim.
export function sync(lots: Operator[], x: Business) {
  let cash = 0,
    owed = 0,
    newUnits = 0
  for (const l of lots) {
    if (!l.employer) newUnits += l.units
    else {
      cash += l.employer.reserves
      owed += l.employer.arrears ?? 0
    }
  }
  // When a second independent operator buys cooperative rights, the
  // positions associated with those rights change employer as well.
  if (newUnits > 0 && newUnits < 10) {
    const coop = lots.find((l) => !l.owner)
    if (coop?.employer) {
      let units = coop.units + newUnits
      for (const l of lots)
        if (!l.employer) {
          const moved = Math.round(
            ((coop.employer.workers ?? 0) * l.units) / units,
          )
          coop.employer.workers! -= moved
          l.employer = startEmployer()
          l.employer.workers = moved
          // Existing lenders did not advance money to the incoming company.
          const free = Math.max(
            0,
            coop.employer.reserves - (coop.employer.advanced ?? 0),
          )
          l.employer.reserves = (free * l.units) / units
          coop.employer.reserves -= l.employer.reserves
          units -= l.units
        }
      newUnits = 0
    }
  }
  const balance = Math.max(0, x.reserves)
  const claims = x.arrears ?? 0
  const residual = (balance * (10 - newUnits)) / 10
  for (const l of lots) {
    const fresh = !l.employer
    const e = (l.employer ??= startEmployer())
    if (fresh) e.reserves = (balance * l.units) / 10
    else if (cash > residual) e.reserves *= residual / cash
    else if (residual > cash) {
      // Bridge loans go to the payroll that has fallen short first.
      const relief = Math.min(owed, residual - cash)
      e.reserves +=
        (owed ? (relief * (e.arrears ?? 0)) / owed : 0) +
        ((residual - cash - relief) * l.units) / (10 - newUnits)
    }
    if (owed > claims) e.arrears = ((e.arrears ?? 0) * claims) / owed
    else if (!l.owner && claims > owed) {
      e.arrears = (e.arrears ?? 0) + (claims - owed)
      e.delinquent = Math.max(e.delinquent ?? 0, x.delinquent ?? 0)
    }
    if (!e.arrears) e.delinquent = 0
  }
}

// Optional Bench observer. Owned by the world, never part of a save.
// A transfer of operating rights in sync() is not a job opening.
type HireObserver = (lots: Lot[], added: number[]) => void
const observers = new WeakMap<World, HireObserver>()
export function employerObserver(w: World) {
  return observers.get(w)
}
export function watchEmployerHires(w: World, observe: HireObserver) {
  observers.set(w, observe)
}

// The labor market clears one occupation and wage. Each employer retains
// its workers after voluntary exits. New staff prefer employers paying on time.
function assign(lots: Operator[], staff: number, w?: World, b?: Base, x?: Business) {
  let retained = 0,
    weight = 0
  for (const l of lots) {
    const e = l.employer!
    retained += e.workers ?? 0
    weight += hiringCapacity(l)
  }
  const hiring = staff >= retained && weight > 0
  let remaining = hiring ? staff - retained : staff
  const observe = w && hiring && remaining > 0 ? observers.get(w) : undefined
  const additions = observe ? [] as number[] : undefined
  const shares = w && b && x && hiring && remaining > 0 && retained > 0
    ? applicantShares(w, b, x, lots, retained) : undefined
  let pool = shares ? 1 : hiring ? weight : retained
  for (let i = 0; i < lots.length; i++) {
    const l = lots[i]
    const e = l.employer!
    const n = shares ? shares[i] : hiring ? hiringCapacity(l) : (e.workers ?? 0)
    const part = pool > 0 ? Math.min(remaining, Math.round((remaining * n) / pool)) : 0
    e.workers = (hiring ? (e.workers ?? 0) : 0) + part
    additions?.push(part)
    remaining -= part
    pool -= n
  }
  if (additions) observe!(lots, additions)
  // If all operators were delinquent when the site got a new lease, the
  // cooperative takes the contracts until the employers resume hiring.
  if (remaining) lots[0].employer!.workers! += remaining
}

// Supplements belong only to the employer who offered them.
function ordinaryPayroll(p: Workshop, x: Business) {
  let base = jobFields.payroll(x) ?? 0
  for (const l of p.lots) base -= l.premium ?? 0
  return Math.max(0, base)
}

// Goods-producing operators share this employment book with services.
// Outside lenders also use this entry point before posting their advances.
export function syncEmployers(p: Workshop, x: Business, w?: World, b?: Base) {
  if (p.item < -1 || p.lots.length < 2) return
  if (engine?.world && !w && !b) return syncPayroll(engine.world, p, x)
  sync(p.lots, x)
  const workers = jobFields.workers(x) ?? 0
  assign(p.lots, workers, w, b, x)
  // Only the start of the wage round consumes the previous premium.
  if (b) for (const l of p.lots) l.premium = undefined
  const base = ordinaryPayroll(p, x)
  for (const l of p.lots) {
    const e = l.employer!
    e.payroll =
      base * (workers ? e.workers! / workers : l.units / 10) + (l.premium ?? 0)
  }
}

export function serviceDispute(
  x: Business, prior: number, p?: Workshop, row = jobFields.workplaceRow(x),
) {
  if (!p || p.item < -1 || p.lots.length < 2) return dispute(x, prior, row)
  const lots: Operator[] = p.lots
  sync(lots, x)
  assign(lots, prior)
  let departures = 0,
    idle = 0
  for (const l of lots) {
    const e = l.employer!
    const quits = dispute(e, e.workers!)
    e.workers! -= quits
    departures += quits
    if (p.item === -1 || !l.stopped) idle += e.workers! * (e.strike ?? 0)
  }
  jobFields.setPay(x, 'quits', departures, row)
  jobFields.setPay(x, 'strike', departures < prior ? idle / (prior - departures) : 0, row)
  return departures
}

// A single employer in default must not block hiring at solvent neighbours.
export function serviceHiringDelay(p: Workshop | undefined, x: Business) {
  if (!p || p.item < -1 || p.lots.length < 2) return x.delinquent ?? 0
  let blocked = 0
  for (const l of p.lots as Operator[])
    blocked +=
      (l.weight ?? l.units) *
      (l.stopped ? 3 : Math.min(3, l.employer?.delinquent ?? 0))
  return blocked / 10
}

export function serviceStaff(b: Base, name: Service, x: Business) {
  const p = b.plots?.[name]
  const row = jobFields.workplaceRow(x)
  const workers = row ? row.columns.workers[row.id] : (x.workers ?? 0)
  const limit = row ? row.columns.trainedLimit[row.id] : (x.trainedLimit ?? Infinity)
  const trained = Math.min(workers, limit)
  if (!p || p.item !== -1 || p.lots.length < 2)
    return trained * (1 - (row ? row.columns.strike[row.id] : (x.strike ?? 0)))
  const lots: Operator[] = p.lots
  sync(lots, x)
  assign(lots, workers)
  let onDuty = 0
  for (const l of lots) {
    const e = l.employer!
    e.staffOnDuty = l.stopped ? 0 : (e.workers ?? 0) * (1 - (e.strike ?? 0))
    onDuty += e.staffOnDuty * ((l.weight ?? l.units) / l.units)
  }
  return workers ? (onDuty * trained) / workers : 0
}

export function payServiceEmployers(
  b: Base,
  name: Service,
  x: Business,
  visits: number,
  supplies: number,
) {
  const p = b.plots?.[name]
  if (!p || p.item !== -1 || p.lots.length < 2) {
    settleCash(b, x)
    return
  }
  const lots: Operator[] = p.lots
  sync(lots, x)
  let capacity = 0
  for (const l of lots)
    capacity += l.employer!.staffOnDuty * ((l.weight ?? l.units) / l.units)
  branchFacts.setEarningsTrend(
    x,
    (branchFacts.earningsTrend(x) ?? branchFacts.profit(x)) * 0.85 +
      branchFacts.profit(x) * 0.15,
  )
  branchFacts.setTurnoverTrend(
    x,
    (branchFacts.turnoverTrend(x) ?? branchFacts.revenue(x)!) * 0.85 +
      branchFacts.revenue(x)! * 0.15,
  )
  const base = ordinaryPayroll(p, x)
  const workers = jobFields.workers(x) ?? 0
  x.reserves = jobFields.setPay(x, 'disbursed', x.arrears = x.delinquent = 0)
  for (const l of lots) {
    const e = l.employer!
    // Only appointments actually performed can be billed. Network receipts
    // and client fees are already in x.revenue and cannot be sold again.
    const share = capacity
      ? (e.staffOnDuty * ((l.weight ?? l.units) / l.units)) / capacity
      : l.units / 10
    l.sales = e.revenue = branchFacts.revenue(x)! * share
    l.made = visits * share
    e.payroll =
      base * (workers ? e.workers! / workers : l.units / 10) + (l.premium ?? 0)
    e.disbursed = e.payroll
    e.cost =
      e.payroll +
      supplies * l.sales +
      ((branchFacts.cost(x)! -
        (jobFields.payroll(x) ?? 0) -
        supplies * branchFacts.revenue(x)!) *
        l.units) /
        10
    e.capacity = (branchFacts.capacity(x)! * l.units) / 10
    e.subsidy = ((x.subsidy ?? 0) * l.units) / 10
    l.result = e.profit = l.sales - e.cost
    e.losses = e.profit < 0 ? e.losses + 1 : 0
    e.state = l.stopped ? '休止' : e.losses >= 3 ? '減産' : '稼働'
    settleCash(b, e, 0, 0, x)
    x.reserves += e.reserves
    x.arrears += e.arrears ?? 0
    jobFields.setPay(x, 'disbursed', jobFields.disbursed(x)! + (e.disbursed))
    x.delinquent = Math.max(x.delinquent, e.delinquent ?? 0)
  }
}

export function closeServicePlots(w: World, shared?: PlotBatch) {
  const batch = shared ?? beginPlots(w)
  for (const id in w.bases) {
    const b = w.bases[id]
    if (
      !b.serviceMarket ||
      !b.businesses ||
      b.unmanned ||
      b.status === 'abandoned'
    )
      continue
    const plots = (b.plots ??= {})
    for (const name of services) {
      const m = b.serviceMarket[name],
        x = b.businesses[name]
      if (!x || !m) continue
      const row = branchRow(x)
      const firmCapacity = row ? branchFacts.capacityAt(row) : x.capacity
      if (!firmCapacity) continue
      const p: Workshop = (plots[name] ??= cooperative(-1))
      if (p.last === w.day) continue
      p.last = w.day
      if (batch) {
        batch.site(2, p, b, x, undefined, m)
        continue
      }
      // The service capacity buffer represents five closings of orders or
      // costs. Transfer rights to one closing, with no inventory to pledge.
      const profit = row ? row.columns.profit[row.id] : x.profit
      const sales = (row ? branchFacts.revenueAt(row) : x.revenue) ?? 0
      p.book = firmCapacity / 5
      const state = jobFields.stateCode(x)
      p.streak =
        state === jobFields.runningState &&
        profit > 0 &&
        !x.subsidy &&
        !x.arrears &&
        sales > 0
          ? p.streak + 1
          : 0
      if (p.lots.length === 1) {
        const l: Operator = p.lots[0]
        l.employer = undefined
        l.made =
          m.served - m.remoteIn + m.remoteOut + (m.clients?.supplied ?? 0)
        l.sales = sales
        l.result = profit
      }
      if (state === jobFields.closedState)
        for (const l of p.lots as Operator[]) {
          l.made = l.sales = l.result = 0
          l.employer = undefined
        }
      if (p.streak || p.track) trackEntry(p, w.day)
    }
  }
  if (!shared) batch?.flush()
}

// A troubled operator may lose its stake through the regular branch review.
// Do not wind up a profitable neighbour, or use its payroll to repay another
// employer's debt. If the entire site is in distress, review it as usual.
export function separateWorkout(b: Base, name: string, x: Business) {
  const p = b.plots?.[name]
  if (!p || p.item < -1 || p.lots.length < 2) return false
  const lots: Operator[] = p.lots
  if (
    !lots.some(
      (l) =>
        !l.stopped &&
        l.employer &&
        branchFacts.profit(l.employer) > 0 &&
        !l.employer.arrears,
    )
  )
    return false
  clearEmployerClaims(b, x, lots, false)
  x.reason = '健全な事業者の雇用を維持し、未払いを事業者別に整理'
  return true
}

function clearEmployerClaims(
  b: Base,
  x: Business,
  lots: Operator[],
  liquidate: boolean,
) {
  sync(lots, x)
  x.reserves = x.arrears = x.delinquent = 0
  for (const l of lots) {
    const e = l.employer!
    if (liquidate) {
      const prior = e.writtenOffWages ?? 0
      dischargeWages(b, e)
      x.writtenOffWages =
        (x.writtenOffWages ?? 0) + ((e.writtenOffWages ?? 0) - prior)
    } else repayArrears(b, e)
    x.reserves += e.reserves
    x.arrears += e.arrears ?? 0
    x.delinquent = Math.max(x.delinquent, e.delinquent ?? 0)
  }
}

// Restructuring and liquidation must not raid a neighbouring payroll.
export function clearGoodsClaims(
  b: Base,
  name: string,
  x: Business,
  liquidate = false,
) {
  const p = b.plots?.[name]
  if (p && p.item >= 0 && p.lots.length > 1)
    clearEmployerClaims(b, x, p.lots, liquidate)
  else if (liquidate) dischargeWages(b, x)
  else repayArrears(b, x)
}
