import { trackEntry } from './entry'
import { settleCash, repayArrears } from './business'
import { dispute } from './employment'
import { services, type Service } from './services'
import type { Base, Business, World } from './types'
import type { Lot, Workshop } from './plots'

// These are subledgers: x.reserves and x.arrears already include their sums.
// Do not add them to the balance sheet a second time.
export type Employer = Business & { staffOnDuty: number }
type Operator = Lot & { employer?: Employer }

function start(): Employer {
  return {
    staffOnDuty: 0,
    state: '稼働',
    reason: '',
    rate: 1,
    reserves: 0,
    profit: 0,
    losses: 0,
    arrears: 0,
    delinquent: 0,
    workers: 0,
    payroll: 0,
  }
}

// Outside financing, repayments, equipment orders and the previous closing's
// transfers to headquarters change the site's ledger between paydays.
// Preserve the differences between employers. New stakes receive their
// portion of cash, never an existing wage claim.
function sync(lots: Operator[], x: Business) {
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
          l.employer = start()
          l.employer.workers = moved
          l.employer.reserves = (Math.max(0, x.reserves) * l.units) / 10
          cash += l.employer.reserves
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
    const e = (l.employer ??= start())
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
    else if (!l.owner) e.arrears = (e.arrears ?? 0) + (claims - owed)
    if (!e.arrears) e.delinquent = 0
  }
}

// The labor market clears one occupation and wage. Each employer retains
// its workers after voluntary exits. New staff prefer employers paying on time.
function assign(lots: Operator[], staff: number) {
  let retained = 0,
    weight = 0
  for (const l of lots) {
    const e = l.employer!
    retained += e.workers ?? 0
    if (!l.stopped) weight += l.units * Math.max(0, 3 - (e.delinquent ?? 0))
  }
  const hiring = staff >= retained && weight > 0
  let remaining = hiring ? staff - retained : staff
  let pool = hiring ? weight : retained
  for (const l of lots) {
    const e = l.employer!
    const n = hiring
      ? l.stopped
        ? 0
        : l.units * Math.max(0, 3 - (e.delinquent ?? 0))
      : (e.workers ?? 0)
    const part = pool ? Math.round((remaining * n) / pool) : 0
    e.workers = (hiring ? (e.workers ?? 0) : 0) + part
    remaining -= part
    pool -= n
  }
  // If all operators were delinquent when the site got a new lease, the
  // cooperative takes the contracts until the employers resume hiring.
  if (remaining) lots[0].employer!.workers! += remaining
}

export function serviceDispute(x: Business, prior: number, p?: Workshop) {
  if (!p || p.item !== -1 || p.lots.length < 2) return dispute(x, prior)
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
    idle += e.workers! * (e.strike ?? 0)
  }
  x.quits = departures
  x.strike = departures < prior ? idle / (prior - departures) : 0
  return departures
}

// A single employer in default must not block hiring at solvent neighbours.
export function serviceHiringDelay(p: Workshop | undefined, x: Business) {
  if (!p || p.item !== -1 || p.lots.length < 2) return x.delinquent ?? 0
  let blocked = 0
  for (const l of p.lots as Operator[])
    blocked +=
      l.units * (l.stopped ? 3 : Math.min(3, l.employer?.delinquent ?? 0))
  return blocked / 10
}

export function serviceStaff(b: Base, name: Service, x: Business) {
  const p = b.plots?.[name]
  const workers = x.workers ?? 0
  const trained = Math.min(workers, x.trainedLimit ?? Infinity)
  if (!p || p.item !== -1 || p.lots.length < 2)
    return trained * (1 - (x.strike ?? 0))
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
  x.earningsTrend = (x.earningsTrend ?? x.profit) * 0.85 + x.profit * 0.15
  x.turnoverTrend = (x.turnoverTrend ?? x.revenue!) * 0.85 + x.revenue! * 0.15
  x.reserves = x.disbursed = x.arrears = x.delinquent = 0
  for (const l of lots) {
    const e = l.employer!
    // Only appointments actually performed can be billed. Network receipts
    // and client fees are already in x.revenue and cannot be sold again.
    const share = capacity
      ? (e.staffOnDuty * ((l.weight ?? l.units) / l.units)) / capacity
      : l.units / 10
    l.sales = e.revenue = x.revenue! * share
    l.made = visits * share
    e.payroll =
      (x.payroll ?? 0) * (x.workers ? e.workers! / x.workers : l.units / 10)
    e.disbursed = e.payroll
    e.cost =
      e.payroll +
      supplies * l.sales +
      ((x.cost! - (x.payroll ?? 0) - supplies * x.revenue!) * l.units) / 10
    e.capacity = (x.capacity! * l.units) / 10
    e.subsidy = ((x.subsidy ?? 0) * l.units) / 10
    l.result = e.profit = l.sales - e.cost
    e.losses = e.profit < 0 ? e.losses + 1 : 0
    e.state = l.stopped ? '休止' : e.losses >= 3 ? '減産' : '稼働'
    settleCash(b, e, 0, 0, x)
    x.reserves += e.reserves
    x.arrears += e.arrears ?? 0
    x.disbursed += e.disbursed
    x.delinquent = Math.max(x.delinquent, e.delinquent ?? 0)
  }
}

export function closeServicePlots(w: World) {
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
      if (!x || !m || !x.capacity) continue
      const p: Workshop = (plots[name] ??= {
        item: -1,
        active: 1,
        lots: [{ owner: '', units: 10, made: 0, sales: 0, result: 0 }],
        book: 0,
        streak: 0,
        pledged: 0,
      })
      if (p.last === w.day) continue
      p.last = w.day
      // The service capacity buffer represents five closings of orders or
      // costs. Transfer rights to one closing, with no inventory to pledge.
      p.book = x.capacity / 5
      p.streak =
        x.state === '稼働' &&
        x.profit > 0 &&
        !x.subsidy &&
        !x.arrears &&
        x.revenue! > 0
          ? p.streak + 1
          : 0
      if (p.lots.length === 1) {
        const l: Operator = p.lots[0]
        delete l.employer
        l.made =
          m.served - m.remoteIn + m.remoteOut + (m.clients?.supplied ?? 0)
        l.sales = x.revenue ?? 0
        l.result = x.profit
      }
      if (x.state === '閉鎖')
        for (const l of p.lots as Operator[]) {
          l.made = l.sales = l.result = 0
          delete l.employer
        }
      if (p.streak || p.track) trackEntry(p, w.day)
    }
  }
}

// A troubled operator may lose its stake through the regular branch review.
// Do not wind up a profitable neighbour, or use its payroll to repay another
// employer's debt. If the entire site is in distress, review it as usual.
export function separateWorkout(b: Base, name: string, x: Business) {
  const p = b.plots?.[name]
  if (!p || p.item !== -1 || p.lots.length < 2) return false
  const lots: Operator[] = p.lots
  if (
    !lots.some(
      (l) =>
        !l.stopped &&
        l.employer &&
        l.employer.profit > 0 &&
        !l.employer.arrears,
    )
  )
    return false
  sync(lots, x)
  x.reserves = x.arrears = x.delinquent = 0
  for (const l of lots) {
    const e = l.employer!
    repayArrears(b, e)
    x.reserves += e.reserves
    x.arrears += e.arrears ?? 0
    x.delinquent = Math.max(x.delinquent, e.delinquent ?? 0)
  }
  x.reason = '健全な事業者の雇用を維持し、未払いを事業者別に整理'
  return true
}
