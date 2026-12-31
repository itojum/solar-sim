import { robotStaff, robotDemand, robotValue } from './robots'
import { defineTable } from '../storage/soa'

// IDs are the register's CSR row numbers. No reference to a shop or a
// settlement account enters these columns. Only the current opening is valid.
const table = defineTable({
  rate: Float64Array,
  losses: Float64Array,
  profit: Float64Array,
  overhead: Float64Array,
  expansion: Float64Array,
  workers: Float64Array,
  openings: Float64Array,
  hours: Float64Array,
  payroll: Float64Array,
  robotUnits: Float64Array,
  robotShare: Float64Array,
  retained: Float64Array,
  flags: Uint8Array,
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

export class FirmDecisions {
  readonly ids: Record<string, number | undefined> = Object.create(null)
  readonly columns: ReturnType<typeof table.allocate>['columns']

  constructor(order: string[], active: Record<string, unknown>) {
    this.columns = table.allocate(order.length).columns
    for (let id = 0; id < order.length; id++)
      if (active[order[id]]) this.ids[order[id]] = id
  }

  // A buyout clears the old loss streak before this month's results.
  acquire(id: number, rate: number) {
    this.columns.losses[id] = 0
    this.columns.rate[id] = rate
  }

  // Market prices and technology are current. Staff and equipment came
  // directly from the ordered branches, not the mutable payment account.
  retain(
    id: number,
    extension: number,
    repeat: boolean,
    price: number,
    limit: number,
  ) {
    const a = this.columns
    const capacity = a.overhead[id] * 36
    const surplus = a.profit[id]
    let plan = repeat
      ? Math.max(extension, Math.min(capacity, surplus))
      : extension
    const workers = a.workers[id]
    const wage = workers ? a.payroll[id] / workers : 0
    if (price > 0 && limit && wage && a.openings[id]) {
      const staff = robotStaff(a.hours[id])
      if (price <= robotValue(staff, workers, wage, a.payroll[id], surplus)) {
        const units = robotDemand(
          limit,
          a.openings[id],
          workers,
          staff,
          a.robotUnits[id],
          a.robotShare[id],
        )
        plan += Math.min(units * price, 0.1 * capacity)
      }
    }
    a.retained[id] = plan
  }

  // Cash is observed only after wages, taxes and dividends have settled.
  operate(id: number, reserves: number) {
    const a = this.columns
    const losses = a.profit[id] < 0 ? a.losses[id] + 1 : 0
    const action = operatingAction(
      a.rate[id],
      !a.rate[id],
      a.profit[id],
      losses,
      reserves,
      a.overhead[id],
      a.flags[id],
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
