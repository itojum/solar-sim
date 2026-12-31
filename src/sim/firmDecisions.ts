import { robotStaff, robotDemand, robotLimit, robotValue } from './robots'
import type { Business } from './types'
import { defineTable } from '../storage/soa'

// IDs are the register's CSR row numbers. No reference to a shop or a
// settlement account enters these columns. Only the current opening is valid.
const table = defineTable({
  rate: Float64Array,
  losses: Float64Array,
  profit: Float64Array,
  expansion: Float64Array,
  workers: Float64Array,
  openings: Float64Array,
  hours: Float64Array,
  payroll: Float64Array,
  robotUnits: Float64Array,
  robotShare: Float64Array,
  action: Uint8Array,
})

export const Action = {
  none: 0,
  hold: 1,
  protect: 2,
  restart: 3,
  hearing: 4,
  full: 5,
  grow: 6,
  orders: 7,
  cut: 8,
  stop: 9,
  cover: 10,
  recall: 11,
  infrastructure: 12,
  trial: 13,
  public: 14,
  standby: 15,
  mandate: 16,
} as const

const reasons = [
  '',
  '',
  '受注・物流復旧を優先',
  '需要回復で試験操業',
  '資金枯渇で閉鎖審査中',
  '採算確保',
  '黒字転換で増産',
  '受注があり操業を維持',
  '継続赤字で減産',
  '運転資金不足で休止',
  '内部留保で操業継続',
  '要員採用後の試験操業',
  '共用インフラの維持',
  '採算の見込みで試験操業',
]
export function decisionReason(
  action: number,
  previous: string,
  grant?: string,
) {
  if (action >= Action.public) return '期限付き公共サービス・' + grant
  return reasons[action] || previous
}

const protect = 1,
  restart = 2,
  orders = 4
export function orderFlags(
  protectedOrder: boolean,
  opportunity: boolean,
  wanted: boolean,
) {
  return (
    (protectedOrder ? protect : 0) |
    (opportunity ? restart : 0) |
    (wanted ? orders : 0)
  )
}

export function operatingAction(
  rate: number,
  paused: boolean,
  profit: number,
  losses: number,
  reserves: number,
  overhead: number,
  flags: number,
) {
  if (flags & protect) return Action.protect
  if (paused) {
    if (flags & restart && (losses < 24 || reserves > 0)) return Action.restart
    return reserves <= 0 && losses >= 24 ? Action.hearing : Action.hold
  }
  if (profit >= 0) return rate + 0.15 >= 1 ? Action.full : Action.grow
  if (flags & orders) return Action.orders
  if (losses < 3) return Action.cover
  return losses >= 9 && reserves <= overhead * 6 ? Action.stop : Action.cut
}

export function basicAction(
  rate: number,
  net: number,
  losses: number,
  reserves: number,
  infrastructure: boolean,
  opportunity: boolean,
  arrears: number,
  mandate: number,
) {
  if (mandate && !arrears) return mandate
  if (infrastructure) return Action.infrastructure
  if (!rate) return opportunity && !arrears ? Action.trial : Action.hold
  if (net >= 0) return Action.full
  if (losses < 3) return Action.cover
  return losses >= 9 && reserves <= 0 ? Action.stop : Action.cut
}

export function nextRate(rate: number, action: number, minimum = 0) {
  switch (action) {
    case Action.protect:
      return Math.min(1, rate + 0.35)
    case Action.restart:
    case Action.trial:
    case Action.recall:
      return 0.35
    case Action.public:
    case Action.infrastructure:
      return 1
    case Action.standby:
      return Math.max(rate, 0.2)
    case Action.mandate:
      return Math.min(1, Math.max(rate + 0.15, minimum))
    case Action.grow:
    case Action.full:
    case Action.orders:
      return Math.min(1, rate + 0.15)
    case Action.cut:
      return Math.max(0.2, rate - 0.15)
    case Action.stop:
      return 0
    default:
      return rate
  }
}

type Columns = ReturnType<typeof table.allocate>['columns']

// Cash, inventory and wage claims still belong to the settlement account.
// Readers shared with independent sites can see the firm's current figures,
// but never retain another writable copy. The account index is fixed in its
// pool. A rebuilt register may attach a different set of columns at opening.
const position = Symbol('firm row')
type Row = { columns: Columns; id: number }
type Account = Business & { [position]: Row }

// The same handle follows the cash slot when a register is rebuilt.
// Shared routines resolve this once, then read the operating columns directly.
// A physical workplace has no firm row, even during regional settlement.
export function decisionRow(shop?: Business) {
  return (shop as Partial<Account> | undefined)?.[position]
}

// Read-only projection for callers inspecting a completed settlement.
const readers = {
  profit: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.profit[r.id] } },
  losses: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.losses[r.id] } },
  rate: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.rate[r.id] } },
  expansion: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.expansion[r.id] } },
  workers: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.workers[r.id] } },
  openings: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.openings[r.id] } },
  hours: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.hours[r.id] } },
  payroll: { enumerable: true, get(this: Account) { const r = this[position]; return r.columns.payroll[r.id] } },
  wage: {
    enumerable: true,
    get(this: Account) {
      const { columns: a, id } = this[position]
      return a.workers[id] ? a.payroll[id] / a.workers[id] : undefined
    },
  },
}

type CashFields = Omit<{ [K in keyof Required<Business>]: Business[K] }, keyof typeof readers>
  & { regionalRow: undefined }

export class FirmDecisions {
  readonly ids: Record<string, number | undefined> = Object.create(null)
  columns: Columns
  private previous?: Columns

  constructor(order: string[], active: Record<string, unknown>) {
    this.columns = table.allocate(order.length).columns
    for (let id = 0; id < order.length; id++)
      if (active[order[id]]) this.ids[order[id]] = id
  }

  // Rotate in lockstep with the two cash account pools. The prior account
  // must continue to show its own figures until its pool is used again.
  begin() {
    const previous = this.columns
    this.columns = this.previous ?? table.allocate(previous.rate.length).columns
    this.previous = previous
  }

  // Keep the ordinary settlement slots in a fixed literal. Defining all
  // slots via descriptors is costly, and replacing existing fields with
  // accessors can move the entire account into dictionary mode.
  account(id: number): Business {
    const cash: CashFields = {
      utility: undefined,
      serviceOffer: undefined,
      clientCost: undefined,
      serviceCoverage: undefined,
      state: '休止',
      reserves: 0,
      reason: '',
      revenue: undefined,
      cost: undefined,
      capacity: undefined,
      jobs: undefined,
      specialists: undefined,
      trainedLimit: undefined,
      manualShift: undefined,
      method: undefined,
      hired: undefined,
      departures: undefined,
      dismissed: undefined,
      mobilityFraction: undefined,
      exitRemainder: undefined,
      quitRemainder: undefined,
      quits: undefined,
      strike: undefined,
      disbursed: undefined,
      arrears: undefined,
      delinquent: undefined,
      badDebt: undefined,
      writtenOffWages: undefined,
      earningsTrend: undefined,
      openingSales: undefined,
      turnoverTrend: undefined,
      recentOutput: undefined,
      liquidationDeferred: undefined,
      valueAdded: undefined,
      inventory: undefined,
      soldCost: undefined,
      stockChange: undefined,
      subsidy: undefined,
      grant: undefined,
      tax: undefined,
      reinvested: undefined,
      capital: undefined,
      capitalBase: undefined,
      originalBase: undefined,
      investor: undefined,
      turnaround: undefined,
      recoveryShares: undefined,
      outside: undefined,
      raised: undefined,
      customerFunds: undefined,
      merchantDue: undefined,
      advanced: undefined,
      float: undefined,
      wageClaim: undefined,
      robots: undefined,
      pit: undefined,
      newHire: undefined,
      closedDay: undefined,
      converted: undefined,
      regionalRow: undefined,
    }
    Object.defineProperties(cash, readers)
    Object.defineProperty(cash, position, { value: { id, columns: this.columns } })
    return cash as CashFields & Business
  }

  rebind(account: Business) {
    const row = (account as Account)[position]
    if (row.columns !== this.columns) row.columns = this.columns
  }

  // A buyout clears the old loss streak before this month's results.
  acquire(id: number, rate: number) {
    this.columns.losses[id] = 0
    this.columns.rate[id] = rate
  }

  // The replacement desk reads the opening row. Retained earnings later
  // use the same staffing and machines, but the newly posted profit.
  robotOrder(id: number, name: string, automation: number) {
    const a = this.columns
    const workers = a.workers[id]
    const openings = a.openings[id]
    if (!openings || !workers || !(a.payroll[id] / workers)) return 0
    if (!a.robotUnits[id] && workers >= openings) return 0
    return this.units(id, robotLimit(name, automation))
  }

  private units(id: number, limit: number) {
    const a = this.columns
    return robotDemand(
      limit, a.openings[id], a.workers[id], robotStaff(a.hours[id]),
      a.robotUnits[id], a.robotShare[id],
    )
  }

  robotWorth(id: number) {
    const a = this.columns
    const workers = a.workers[id]
    const payroll = a.payroll[id]
    return robotValue(robotStaff(a.hours[id]), workers,
      workers ? payroll / workers : 0, payroll, a.profit[id])
  }

  // Market prices and technology are current. Staff and equipment came
  // directly from the ordered branches, not the mutable payment account.
  retain(
    id: number,
    capacity: number,
    extension: number,
    repeat: boolean,
    price: number,
    limit: number,
  ) {
    const a = this.columns
    const surplus = a.profit[id]
    const plan = repeat
      ? Math.max(extension, Math.min(capacity, surplus))
      : extension
    if (!(price > 0 && limit && a.openings[id])) return plan
    const workers = a.workers[id]
    if (!workers || !(a.payroll[id] / workers) || !(price <= this.robotWorth(id)))
      return plan
    const units = this.units(id, limit)
    return plan + Math.min(units * price, 0.1 * capacity)
  }

  // Cash is observed only after wages, taxes and dividends have settled.
  operate(id: number, reserves: number, overhead: number, flags: number) {
    const a = this.columns
    const losses = a.profit[id] < 0 ? a.losses[id] + 1 : 0
    const action = operatingAction(
      a.rate[id],
      !a.rate[id],
      a.profit[id],
      losses,
      reserves,
      overhead,
      flags,
    )
    a.losses[id] = losses
    a.rate[id] = nextRate(a.rate[id], action)
    a.action[id] = action
    return action
  }

  basic(
    id: number,
    subsidy: number,
    reserves: number,
    arrears: number,
    infrastructure: boolean,
    opportunity: boolean,
    mandate: number,
    minimum: number,
  ) {
    const a = this.columns
    const net = a.profit[id] + subsidy
    const losses = net < 0 ? a.losses[id] + 1 : 0
    const action = basicAction(
      a.rate[id],
      net,
      losses,
      reserves,
      infrastructure,
      opportunity,
      arrears,
      mandate,
    )
    a.losses[id] = losses
    a.rate[id] = nextRate(a.rate[id], action, minimum)
    a.action[id] = action
  }
}
