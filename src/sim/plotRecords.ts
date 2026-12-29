import type { Lot, Workshop } from './plots'

// All kinds of operating rights share the same accounting and staff
// records. Reserve optional slots before the first transfer or default.
export function newLot(owner: string, units: number): Lot {
  const lot = {
    owner, units, made: NaN, sales: NaN, result: NaN,
    employer: undefined,
    stopped: undefined,
    operating: undefined,
    equipment: undefined,
    premium: undefined,
    method: undefined,
    weight: undefined,
  }
  lot.made = lot.sales = lot.result = 0
  return lot
}

export function cooperative(item: number): Workshop {
  const plot: Workshop = {
    item,
    active: NaN,
    lots: [newLot('', 10)],
    streak: 0,
    pledged: NaN,
    book: NaN,
    last: undefined,
    track: undefined,
    accounts: undefined,
    ownerLoss: undefined,
    sharedBridge: undefined,
    installed: undefined,
  }
  plot.active = 1
  plot.pledged = plot.book = 0
  return plot
}
