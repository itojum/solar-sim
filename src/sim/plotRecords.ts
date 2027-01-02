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

// Rights are traded in binary fractions of a plot, so the ten plots of a
// workshop always sum exactly. Older saves hold whole plots only.
const rightsPerPlot = 1024
export const wholeRights = (units: number) =>
  Math.floor(units * rightsPerPlot) / rightsPerPlot
export const tradable = (units: number) =>
  units > 0 && Number.isSafeInteger(units * rightsPerPlot)
// Cash raised at founding: the plots, and half their price (one plot at most)
// left as the head office's working money.
export const foundingUnits = (units: number) => units + Math.min(1, units / 2)
export const plotsText = (units: number) =>
  Number.isInteger(units)
    ? units + '区画'
    : Number((units * 10).toPrecision(2)) + '%分の区画'
