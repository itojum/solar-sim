import * as branchFacts from './branchFacts'
import { investable } from './investmentCash'
import { invest } from './investment'
import { bookPit } from './capital'
import { borrowForPit, pitCredit } from './credit'
import { jobUnits, takeMaterial } from './building'
import { subscribe } from './equity'
import { design } from './industrialPolicy'
import { installed } from './industry'
import { material } from './materialId'
import { plantLines } from './pitLines'
import { products } from './products'
import type { Port } from './portQuotes'
import type { World } from './types'

// A plant is sized for the town around it. A mine that digs for other bodies may
// open pits beside it, sized by the orders and by what they earn. Each standard
// line of a pit takes the material, hands, robots, power, fuel and upkeep of a
// line in the town.

// Without a purchase history the mine can only add a pilot pit.
const pace = 1 / 24
// Part of the port's building material that a pit may buy in a month.
const share = 0.25
// As for a new factory, sales must return the cost within ten years.
const payback = 120
const bankShare = 0.6

// `room` is the monthly quantity this town may expect to sell abroad, and
// `netback` what is left of the price there after duty, freight and margin.
export function growPit(
  w: World,
  b: Port,
  i: number,
  name: string,
  room: number,
  netback: number,
  // Months since the last survey of this good. Work is ordered for all of them.
  months = 1,
) {
  const p = b.plant,
    f = w.factions[b.ownerId],
    x = b.businesses?.[name]
  if (!x) return
  const rated = p.available?.[i] ?? 0
  const cost = p.productionCost?.[i] ?? products[i].price
  // A merchant who actually paid for ore in the last loading cycle can
  // underwrite a larger expansion. Never count the inquiry as a receipt.
  const deal = b.mineAgreements?.[i]
  const pricePaid = Math.min(deal?.price ?? 0, netback)
  const repeat =
    deal &&
    deal.seller === b.ownerId &&
    deal.expires > w.day &&
    deal.last !== undefined &&
    w.day - deal.last <= 90 &&
    pricePaid > cost &&
    deal.monthly >= rated / 2 &&
    (branchFacts.turnoverTrend(x) ?? 0) >= (rated * deal.price) / 2
  const trend = branchFacts.earningsTrend(x) ?? 0
  if (
    b.unmanned ||
    b.blockade ||
    b.damage > 0.1 ||
    (b.maintenancePaid ?? 1) < 1 ||
    b.status === 'declining' ||
    b.status === 'evacuating' ||
    (x.state !== '稼働' && !(repeat && x.state === '減産')) ||
    x.rate < (repeat ? 0.8 : 1) ||
    x.arrears ||
    (!repeat && !(trend > 0)) ||
    !((x.workers ?? 0) >= 0.8 * (x.openings ?? 0))
  )
    return
  // Only a mine that is busy and whose ore is carried away has a reason to grow.
  // One held back by power, fuel or staff has a small ceiling and little margin.
  if (
    !(rated > 0) ||
    rated >= room ||
    p.made[i] < 0.5 * rated ||
    p.stock[i] > 0.9 * p.target[i]
  )
    return
  const scale = installed(b)
  const lines = scale * plantLines(x)
  const output = rated / lines
  // Material for one standard line, at the cost of a new mine in this town.
  const perLine = jobUnits(design(b, name)) / scale
  const price = p.price[material]
  const margin = output * ((repeat ? pricePaid : netback) - cost)
  // Charge each additional line the recent operating deficit per line,
  // including when the bank can finance only part of the requested pit.
  if (!(payback * (margin + Math.min(0, trend) / lines) >= perLine * price))
    return
  const added = Math.min(
    lines * months * (repeat ? 1 / 6 : pace),
    (room - rated) / output,
    (Math.min(1, months * share) * p.stock[material]) / perLine,
  )
  const bill = added * perLine * price
  if (!(bill > 0)) return
  const own = Math.min(bill, investable(x))
  const loan = Math.min(bill - own, bankShare * bill, pitCredit(b, f, name))
  if (loan > 0) borrowForPit(b, f, name, loan)
  const sale = subscribe(w, f, bill - own - loan, x.outside)
  if (sale.held) x.outside = sale.held
  const paid = own + loan + sale.paid
  if (own > 0) invest(x, own)
  if (!(paid > 0)) return
  takeMaterial(b, paid / price)
  bookPit(b, x, (added * paid) / bill, paid)
  x.reason = '輸出向けの区画を増設'
}
