import { numericRow } from './numericRows'
import {
  workshop,
  loadOwners,
  landOwners,
  ownerOutput,
  type Manifest,
} from './ownerStock'
import { firmBranches, type Branch } from './firmBranches'
import type { Workplace } from './workplaces'
import { payrollVariance } from './costing'
import type { Base, Business } from './types'

export type EnterpriseStock = {
  // The makers' own unsold output in the port, and its cost.
  quantity: number[]
  value: number[]
  // Goods taken from the store and paid for on the spot.
  shipped: number[]
  direct?: Record<number, number>
  // Paid at loading. Recognize the sale and release its cost at closing.
  purchases?: Record<number, { revenue: number; cost: number }>
  // Goods put aboard since the last closing, and those whose voyage ended,
  // with the part that the buyers accepted and pay for.
  loaded?: number[]
  landed?: number[]
  paid?: number[]
  // Everything on its way to a buyer, and the makers' share of it at cost.
  aboard?: number[]
  transit?: number[]
  transitValue?: number[]
}
const row = () => numericRow(40)

// Goods leave the port with the ship but are paid for at the other end.
export function consign(b: Base, i: number, quantity: number) {
  if (!b.enterpriseStock) return
  const manifest = loadOwners(b, i, quantity)
  if (manifest) for (const line of manifest) quantity -= line.units
  ;(b.enterpriseStock.loaded ??= row())[i] += Math.max(0, quantity)
  return manifest
}
// A voyage ended with this much accepted out of what was put aboard.
export function deliver(
  b: Base,
  i: number,
  dispatched: number,
  accepted: number,
  manifest?: Manifest,
) {
  const s = b.enterpriseStock
  if (!s) return
  if (manifest) {
    const ratio = accepted / dispatched
    const privateUnits = landOwners(b, i, manifest, ratio)
    dispatched = Math.max(0, dispatched - privateUnits)
    accepted = dispatched * ratio
  }
  ;(s.landed ??= row())[i] += dispatched
  ;(s.paid ??= row())[i] += accepted
}
// Closed firms lose their goods ashore to the local merchants. Cargoes at sea
// remain theirs until they land (see settleEstate).
export function forfeit(b: Base, items: readonly number[]) {
  const s = b.enterpriseStock
  if (!s) return
  for (const i of items) {
    const p = workshop(b, i)
    if (p) for (const id in p.accounts) surrender(b, p, id)
    s.quantity[i] = s.value[i] = 0
  }
}
export function hasCargo(b: Base, items: readonly number[]) {
  return items.some((i) => (b.enterpriseStock?.transit?.[i] ?? 0) > 0)
}
// Share of the cargoes at sea that belongs to the local maker.
export function cargoShare(b: Base, i: number) {
  const all = b.enterpriseStock?.aboard?.[i] ?? 0
  return all > 0 ? Math.min(1, b.enterpriseStock!.transit![i] / all) : 0
}

// Move the month's departures and arrivals through the books. The maker owns
// what it could supply; the rest of a cargo is the merchants'. Returns what
// buyers paid the maker for, and what all goods of the maker that landed cost.
export function settleCargo(
  s: EnterpriseStock,
  i: number,
  own: number,
  average: number,
) {
  const loaded = s.loaded?.[i] ?? 0,
    landed = s.landed?.[i] ?? 0
  if (!loaded && !landed) return
  const aboard = (s.aboard ??= row()),
    transit = (s.transit ??= row()),
    value = (s.transitValue ??= row())
  const sent = Math.min(own, loaded)
  aboard[i] += loaded
  transit[i] += sent
  value[i] += sent * average
  if (loaded) s.loaded![i] = 0
  let sold = 0,
    cost = 0
  if (landed) {
    const paid = s.paid![i]
    // Ships that left before these records settle from the stock ashore.
    const known = Math.min(landed, aboard[i])
    const part = aboard[i] > 0 ? known / aboard[i] : 0
    const units = transit[i] * part
    const share = known > 0 ? Math.min(1, units / known) : 0
    cost = value[i] * part
    sold = paid * (known / landed) * share
    if (known < landed) {
      const old = paid * (1 - known / landed)
      s.shipped[i] += old
      s.paid![i] -= old
    }
    if (part >= 1 - 1e-12) aboard[i] = transit[i] = value[i] = 0
    else {
      aboard[i] -= known
      transit[i] -= units
      value[i] -= cost
    }
    // The merchants collect what is left.
    s.paid![i] = Math.max(0, s.paid![i] - sold)
    s.landed![i] = 0
  }
  return { sent, sold, cost }
}

// Below the smallest normal double a unit price can overflow even for
// ordinary payroll. Treat subnormal output as idle machine residue.
const minNormal = 2 ** -1022
function output(n: number) {
  return n >= minNormal ? n : 0
}

// A producer's subledger owns only unsold local output. Imported goods and
// legacy public reserves remain in the physical store, never in this ledger.
// Record the cost of the actual deliveries, not the value of this month's
// output. Intermediate withdrawals and sales to exporters are deliveries too.
type Receipts = Map<Base, number>
export function sellOutput(
  b: Base,
  name: string,
  items: readonly number[],
  branches: Branch[] | null | undefined = firmBranches(b, name),
  reuse?: Sales,
  workplace?: Workplace,
  split?: boolean,
) {
  // Liquidate physical inventory and cargoes at their dispatch port. Combine
  // the proceeds, never the lots or their origin and loan records.
  const total = reuse ?? blankSales()
  if (reuse) {
    total.collected = total.revenue = total.soldCost = 0
    total.inventory = total.transit = total.stockChange = total.cost = 0
    total.receipts = undefined
  }
  if (!branches) localOutput(b, name, items, total, undefined, workplace)
  else {
    for (let j = 0; j < branches.length; j++) {
      const { site, shop, workplace: local } = branches[j]
      localOutput(site, name, items, total, shop, local, split)
    }
  }
  return total
}

export function blankSales() {
  const sale = {
    collected: NaN,
    revenue: 0,
    soldCost: 0,
    inventory: 0,
    transit: NaN,
    receipts: undefined as Receipts | undefined,
    stockChange: 0,
    cost: 0,
  }
  sale.collected = sale.transit = 0
  return sale
}
type Sales = ReturnType<typeof blankSales>

export function factoryStock(b: Base) {
  return (b.enterpriseStock ??= {
    quantity: row(),
    value: row(),
    shipped: row(),
    loaded: undefined,
    aboard: undefined,
    transit: undefined,
    transitValue: undefined,
    landed: undefined,
    paid: undefined,
    direct: undefined,
    purchases: undefined,
  })
}

function localOutput(
  b: Base,
  name: string,
  items: readonly number[],
  total: Sales,
  branch?: Business,
  workplace?: Workplace,
  split?: boolean,
) {
  const shop = branch ?? workplace?.shop ?? b.businesses?.[name]
  const p = b.plant!
  // Each site has one product per line. Record local production before
  // regional consolidation, so a subsidiary cannot inherit the whole group.
  const sole = items.length === 1 ? output(p.made[items[0]]) : undefined
  if (shop && sole !== undefined && shop.state !== '閉鎖') {
    const made = sole
    if (made > 0)
      shop.recentOutput = Math.max(made, (shop.recentOutput ?? 0) * 0.9)
  }
  const ledger = factoryStock(b)
  let revenue = 0,
    inventory = 0,
    soldCost = 0,
    opening = 0,
    transit = 0,
    writeOff = 0
  let received = 0,
    collected = 0
  // The regional review already checked every plot on the line. No
  // operator stock, receipts or cargo can survive this empty local close.
  // Keep the idle shift and the ordinary decay of the transit buffer.
  const item = items[0]
  if (
    split === false && sole === 0 && p.made[item] === 0 &&
    ledger.quantity[item] === 0 && ledger.value[item] === 0 &&
    !ledger.purchases?.[item] && !ledger.loaded?.[item] &&
    !ledger.landed?.[item] && !ledger.transitValue?.[item]
  ) {
    if (branch) postSales(branch, 0, 0, 0, 0, 0)
    total.cost += shop?.payroll ?? 0
    return
  }
  let madeCost = 0
  if (sole !== undefined) {
    const i = items[0]
    madeCost = sole * (p.productionCost?.[i] ?? p.price[i])
  } else {
    for (const i of items)
      madeCost += output(p.made[i]) * (p.productionCost?.[i] ?? p.price[i])
  }
  // Absorb actual factory wages into units made. Idle payroll remains an
  // expense if there is no output. Never count the same wages twice.
  // The district may open a new branch between registration and payment.
  // Its catalogue stays valid, but payroll and lots use the site's live gear.
  const wages = payrollVariance(
    b, name, shop, workplace?.items, branch ? undefined : workplace?.gear?.tools,
  )
  // For a finite numerator, the overflow threshold is at most one.
  // Also, 2 / MAX_VALUE is less than the smallest normal double. For
  // small payrolls and a normal denominator we need no tiny quotient.
  const active =
    madeCost > 0 &&
    ((madeCost > 1 && Number.isFinite(wages)) ||
      (madeCost >= minNormal && Math.abs(wages) <= 2) ||
      madeCost > Math.abs(wages) / Number.MAX_VALUE)
  const adjustment = active ? Math.max(0, 1 + wages / madeCost) : 1
  for (let k = 0; k < items.length; k++) {
    const i = items[k]
    const purchase = ledger.purchases?.[i]
    if (purchase) {
      collected += purchase.revenue
      received += purchase.revenue
      revenue += purchase.revenue
      soldCost += purchase.cost
      opening += purchase.cost
      delete ledger.purchases![i]
    }
    const prior = ledger.quantity[i]
    const cost = ledger.value[i]
    opening += cost + (ledger.transitValue?.[i] ?? 0)
    const price = p.salePrice?.[i] || p.price[i]
    let made = sole ?? output(p.made[i])
    const basis =
      sole !== undefined ? madeCost : made * (p.productionCost?.[i] ?? p.price[i])
    let produced = basis * adjustment
    // The household ledger can be shorter than the factory catalogue.
    const unpaid = p.unpaid && i < p.unpaid.length ? (p.unpaid[i] ?? 0) : 0
    const spoiled = p.spoiled?.[i] ?? 0
    let local = Math.max(0, p.used[i] - spoiled - unpaid)
    let room = p.stock[i]
    const plots = split === false
      ? undefined
      : !branch && workplace?.items[0] === i && workplace.plot
        ? workplace.plot
        : workshop(b, i)
    let spoilage = Math.min(prior, spoiled)
    if (plots && plots.lots.length > 1) {
      const fixed = ledger.direct?.[i] ?? 0
      const spot = Math.max(0, ledger.shipped[i] - fixed)
      if (fixed) ledger.direct![i] = 0
      const o = ownerOutput(
        plots,
        b,
        prior,
        made,
        produced,
        spoiled,
        local + spot,
        room,
        (ledger.loaded?.[i] ?? 0) + fixed,
        price,
      )
      opening += o.opening
      revenue += o.revenue
      inventory += o.inventory
      transit += o.transit
      soldCost += o.soldCost
      writeOff += o.writeOff
      plots.ownerLoss = o.writeOff
      spoilage = o.spoilage
      made *= o.remaining
      produced *= o.remaining
      room = Math.max(0, room - o.held)
      const here = Math.max(0, o.sold - spot)
      p.ownSales = (p.ownSales ?? 0) + here * price
      local = Math.max(0, local - here)
      ledger.shipped[i] = fixed + Math.max(0, spot - o.sold)
    }
    const loss =
      prior > 0 && prior < minNormal
        ? cost
        : prior > 0
          ? (cost * spoilage) / prior
          : 0
    const units = output(Math.max(0, prior - spoilage + made))
    const value = cost - loss + produced
    const empty =
      units === 0 ||
      // output() has already removed subnormal quantities.
      (value > 2 && (units <= 1 || !Number.isFinite(value)) &&
        units <= value / Number.MAX_VALUE)
    const average = empty ? 0 : value / units
    let sent = 0
    if (ledger.loaded?.[i] || ledger.landed?.[i]) {
      const spoken = Math.min(units, local + ledger.shipped[i])
      const cargo = settleCargo(ledger, i, empty ? 0 : units - spoken, average)!
      received += cargo.sold * price
      revenue += cargo.sold * price
      soldCost += cargo.cost
      sent = cargo.sent
    }
    transit += ledger.transitValue?.[i] ?? 0
    if (empty) {
      writeOff += cost + produced
      ledger.quantity[i] = ledger.value[i] = 0
      continue
    }
    const sold = Math.min(units - sent, local + ledger.shipped[i])
    const held = Math.max(0, Math.min(room, units - sent - sold - unpaid))
    // Destruction and unmetered withdrawals do not earn revenue.
    writeOff += loss + Math.max(0, units - sent - sold - held) * average
    revenue += sold * price
    // Deliveries within the port; the rest was shipped to other buyers.
    p.ownSales =
      (p.ownSales ?? 0) + Math.max(0, sold - ledger.shipped[i]) * price
    soldCost += sold * average
    inventory += held * average
    ledger.quantity[i] = held
    ledger.value[i] = held * average
    // Whatever the maker did not own belonged to the merchants.
    ledger.shipped[i] = Math.max(0, ledger.shipped[i] - sold)
  }
  inventory += transit
  const stockChange = inventory - opening
  if (received > 0) (total.receipts ??= new Map()).set(b, received)
  // Keep branch postings independent, including their individual transit
  // peaks. The consolidated result alone needs a receipts map.
  if (branch)
    postSales(branch, revenue, soldCost, inventory, stockChange, transit)
  total.collected += collected
  total.revenue += revenue
  total.soldCost += soldCost
  total.inventory += inventory
  total.transit += transit
  total.stockChange += stockChange
  total.cost += soldCost + writeOff + (active ? 0 : wages)
}

export function recordSales(x: Business, sales: Sales) {
  postSales(
    x,
    sales.revenue,
    sales.soldCost,
    sales.inventory,
    sales.stockChange,
    sales.transit,
  )
}

export function postSales(
  x: Business,
  revenue: number,
  soldCost: number,
  inventory: number,
  stockChange: number,
  transit: number,
) {
  x.revenue = revenue
  x.soldCost = soldCost
  x.inventory = inventory
  x.stockChange = stockChange
  // Follows the largest cargo and forgets it over two years, so that the money
  // is not paid out in the very month a ship lands.
  const float = Math.max(transit, (x.float ?? 0) * (1 - 1 / 24))
  x.float = float > 1e-3 * (x.capacity ?? 0) ? float : undefined
}

// On liquidation the cooperative acquires both goods and outstanding
// deliveries. Old manifests fall through to its estate on arrival.
export function surrender(b: Base, p: import('./plots').Workshop, id: string) {
  const a = p.accounts?.[id],
    s = b.enterpriseStock,
    i = p.item
  if (i < 0 || !a || !s) return
  s.quantity[i] += a.stock
  s.value[i] += a.value
  if (a.afloat > 0) {
    ;(s.aboard ??= row())[i] += a.afloat
    ;(s.transit ??= row())[i] += a.afloat
    ;(s.transitValue ??= row())[i] += a.transit
  }
  if (a.arrived > 0) {
    ;(s.aboard ??= row())[i] += a.arrived
    ;(s.transit ??= row())[i] += a.arrived
    ;(s.transitValue ??= row())[i] += a.cost
    deliver(b, i, a.arrived, a.accepted)
  }
  delete p.accounts![id]
  if (p.lots.length === 2) p.accounts = undefined
}
