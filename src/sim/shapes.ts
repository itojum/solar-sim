import type { Equipment } from './methods'
import type { Business, World } from './types'

// Monthly closings visit every firm and its machines dozens of times. V8 reads
// a field quickly only while the objects at that place have the same layout,
// i.e. the same fields added in the same order and none deleted. Both records
// are therefore laid out in full, and an absent value is undefined. JSON drops
// those, so a save does not change, but a loaded one has to be laid out again.
type Full<T> = { [K in keyof Required<T>]: T[K] }

export function layOutBusiness(x: Business): Business {
  const full: Full<Business> = {
    state: x.state,
    rate: x.rate,
    profit: x.profit,
    reserves: x.reserves,
    losses: x.losses,
    reason: x.reason,
    revenue: x.revenue,
    cost: x.cost,
    payroll: x.payroll,
    capacity: x.capacity,
    wage: x.wage,
    workers: x.workers,
    jobs: x.jobs,
    openings: x.openings,
    specialists: x.specialists,
    trainedLimit: x.trainedLimit,
    hours: x.hours,
    method: x.method,
    hired: x.hired,
    departures: x.departures,
    dismissed: x.dismissed,
    mobilityFraction: x.mobilityFraction,
    exitRemainder: x.exitRemainder,
    disbursed: x.disbursed,
    arrears: x.arrears,
    delinquent: x.delinquent,
    badDebt: x.badDebt,
    writtenOffWages: x.writtenOffWages,
    earningsTrend: x.earningsTrend,
    turnoverTrend: x.turnoverTrend,
    valueAdded: x.valueAdded,
    inventory: x.inventory,
    soldCost: x.soldCost,
    stockChange: x.stockChange,
    subsidy: x.subsidy,
    grant: x.grant,
    tax: x.tax,
    expansion: x.expansion,
    reinvested: x.reinvested,
    capital: x.capital,
    capitalBase: x.capitalBase,
    originalBase: x.originalBase,
    investor: x.investor,
    outside: x.outside,
    raised: x.raised,
    advanced: x.advanced,
    float: x.float,
    wageClaim: x.wageClaim,
    robots: x.robots,
    pit: x.pit,
    newHire: x.newHire,
    closedDay: x.closedDay,
    converted: x.converted,
  }
  return full
}

export function layOutEquipment(x: Equipment): Equipment {
  const full: Full<Equipment> = {
    levels: x.levels,
    reason: x.reason,
    samples: x.samples,
    head: x.head,
    trial: x.trial,
    offer: x.offer,
    commissioned: x.commissioned,
    cluster: x.cluster,
  }
  return full
}

// Fields of an older version that the types no longer know are kept.
function relay<T extends object>(
  book: Record<string, T> | undefined,
  lay: (x: T) => T,
) {
  for (const name in book)
    book[name] = Object.assign(lay(book[name]), book[name])
}
export function layOutWorld(w: World) {
  for (const id in w.bases) {
    relay(w.bases[id].businesses, layOutBusiness)
    relay(w.bases[id].equipment, layOutEquipment)
  }
}
