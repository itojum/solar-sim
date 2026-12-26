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

// Largest growth of a mine in a month: about one and a half times in a year.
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
) {
  const p = b.plant,
    f = w.factions[b.ownerId],
    x = b.businesses?.[name]
  if (
    !x ||
    b.unmanned ||
    b.blockade ||
    b.damage > 0.1 ||
    (b.maintenancePaid ?? 1) < 1 ||
    b.status === 'declining' ||
    b.status === 'evacuating' ||
    x.state !== '稼働' ||
    x.rate < 1 ||
    x.arrears ||
    !((x.earningsTrend ?? 0) > 0) ||
    !((x.workers ?? 0) >= 0.8 * (x.openings ?? 0))
  )
    return
  const rated = p.available?.[i] ?? 0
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
  const lines = scale * plantLines(b, x)
  const output = rated / lines
  // Material for one standard line, at the cost of a new mine in this town.
  const perLine = jobUnits(design(b, name)) / scale
  const price = p.price[material]
  const cost = p.productionCost?.[i] ?? products[i].price
  if (!(payback * output * (netback - cost) >= perLine * price)) return
  const added = Math.min(
    lines * pace,
    (room - rated) / output,
    (share * p.stock[material]) / perLine,
  )
  const bill = added * perLine * price
  if (!(bill > 0)) return
  const loan = Math.min(bankShare * bill, pitCredit(b, f, name))
  if (loan > 0) borrowForPit(b, f, name, loan)
  const sale = subscribe(w, f, bill - loan, x.outside)
  if (sale.held) x.outside = sale.held
  const paid = loan + sale.paid
  if (!(paid > 0)) return
  takeMaterial(b, paid / price)
  bookPit(b, x, (added * paid) / bill, paid)
  x.reason = '輸出向けの区画を増設'
}
