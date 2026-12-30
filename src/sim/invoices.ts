import { collectExternal } from './externalCredit'
import { payOffice, settleSpaceFreight } from './merchantOffice'
import { settleInfrastructure } from './infrastructure'
import { orderOfficeWork } from './businessOffice'
import type { Branch } from './firmBranches'
import { settleCargo } from './sales'
import { diggingAt } from './ore'
import { factoryLayout, facilityName, firstPlant } from './factories'
import { dome } from './habitat'
import { resources } from './core'
import { maintenanceUnits } from './facilities'
import { refiningInput } from './industry'
import { material } from './materialId'
import { collectPurchase, settleEstate } from './credit'
import type { Base, Faction, World } from './types'

// Only the current synchronous invoice can use these weights. The first
// actual upkeep charge evaluates every slot, including idle facilities.
const units: number[] = []
const needs = new Float64Array(5)
type Bills = Record<string, number>
type Invoice = {
  bills: Bills
  layout: ReturnType<typeof factoryLayout>
  byItem?: Float64Array
  totalUnits: number
}
function charge(bills: Bills, name: string, quantity: number, price: number) {
  bills[name] = (bills[name] ?? 0) + quantity * price
}

// Equipment precedes factories on the invoice even though maintenanceUnits
// sums them in the opposite order. Keep both addition orders unchanged.
function splitUpkeep(b: Base, upkeep: number, invoice: Invoice, price: number) {
  if (!(upkeep > 0)) return
  const { bills, layout, byItem } = invoice
  if (!invoice.totalUnits)
    invoice.totalUnits = Math.max(1e-9, maintenanceUnits(b, units, layout))
  const unit = upkeep / invoice.totalUnits
  let left = upkeep
  const count = b.facilities.length
  for (let j = 0; j < count; j++) {
    if (!units[j]) continue
    const share = unit * units[j]
    charge(bills, j === 5 ? '造船所' : b.facilities[j].type, share, price)
    left -= share
  }
  // A smaller factory list can leave unused weights beyond its end.
  for (let j = 0; j < layout.names.length; j++) {
    const share = unit * units[count + j]
    const item = layout.items[j]
    if (byItem && item >= firstPlant) byItem[item] += share * price
    else charge(bills, layout.names[j], share, price)
    left -= share
  }
  // Homes and common areas belong to the residents.
  charge(bills, b.habitat?.type ?? b.facilities[3].type, Math.max(0, left), price)
}

// The daily meter adds up what every basic facility drew and what the whole
// site used for upkeep, and the lots of metal carry that total. Split it into
// the actual users: upkeep by equipment, the rest by each process's own needs.
function meteredBills(
  b: Base,
  i: number,
  total: number,
  invoice: Invoice,
  price: number,
) {
  const p = b.plant!,
    r = resources[i]
  const upkeep = Math.min(
    total,
    (b.maintenance?.[r] ?? 0) * (b.maintenancePaid ?? 1),
  )
  const bills = invoice.bills
  splitUpkeep(b, upkeep, invoice, price)
  const c = b.cycles,
    g = b.grid
  const usable = g ? g.solar + g.firm : 0
  needs.fill(0)
  if (i === 0) {
    needs[1] = 0.012 * diggingAt(b, 1) * p.made[1]
    if (c) {
      needs[3] = c.farmWater * p.made[3]
      needs[4] = c.fuelWater * p.made[4]
    }
    if (g && usable > 0) needs[2] = (g.feed / usable) * p.made[2]
  } else if (i === 2) {
    needs[1] = refiningInput(b) * p.made[1]
    if (c) {
      needs[0] = c.waterPower * p.made[0]
      needs[3] = c.farmPower * p.made[3]
      needs[4] = c.fuelPower * p.made[4]
    }
  } else if (i === 4) {
    needs[1] = 0.008 * diggingAt(b, 1) * p.made[1]
    if (g && usable > 0) needs[2] = (g.fuel / usable) * p.made[2]
  }
  let sum = 0
  for (const n of needs) sum += n
  const rest = total - upkeep
  if (!(sum > 0)) charge(bills, facilityName(b, 1)!, rest, price)
  else
    for (let j = 0; j < 5; j++)
      if (needs[j])
        charge(bills, facilityName(b, j)!, (rest * needs[j]) / sum, price)
}

// Materials drawn by each facility this month, at the price the seller got.
// For a closing, post single-product factories straight to their item
// slots. Utilities, homes and the yard still need distinct names. A caller
// without a scratch row gets the full independent book in posting order.
export function materialBills(
  b: Base,
  byItem?: Float64Array,
  layout = factoryLayout(b),
) {
  const p = b.plant!,
    lots = p.inputLots ?? []
  const bills: Record<string, number> = Object.create(null)
  byItem?.fill(0)
  const invoice: Invoice = { bills, layout, byItem, totalUnits: 0 }
  for (let k = 0; k < lots.length; k += 3) {
    const out = lots[k],
      item = lots[k + 1]
    const price = p.salePrice?.[item] || p.price[item]
    if (out === 1 && item < 5) {
      meteredBills(b, item, lots[k + 2], invoice, price)
      continue
    }
    if (byItem && out >= firstPlant) {
      byItem[out] += lots[k + 2] * price
      continue
    }
    const name = facilityName(b, out)
    if (name) charge(bills, name, lots[k + 2], price)
  }
  const price = p.salePrice?.[material] || p.price[material]
  splitUpkeep(b, b.repairs?.used ?? 0, invoice, price)
  return bills
}

// Split a facility's cash expense into payroll, goods and everything else.
// The rest is rent, contractors and fees, earned by residents of the site.
// Returns what is still owed if the booked cost fell short of the goods.
export function settleInvoices(
  b: Base,
  goods: number | undefined,
  cost: number,
  stockChange: number,
  payroll: number,
  officeLimit = 0,
  branches?: Branch[],
  clientName?: string,
) {
  const other = cost + stockChange - payroll - (goods ?? 0)
  // Reserve only the already funded part of manufacturing overhead.
  // Regional firms order on behalf of the sites using their equipment.
  const order = Math.min(officeLimit, Math.max(0, other))
  postInvoice(b, order, Math.max(0, other - order), branches, clientName)
  return Math.max(0, -other)
}

export function postInvoice(
  b: Base,
  order: number,
  local: number,
  branches?: Branch[],
  clientName?: string,
) {
  if (order > 0) {
    if (branches?.length)
      for (const { site, weight } of branches)
        orderOfficeWork(site, order * weight, clientName)
    else orderOfficeWork(b, order, clientName)
  }
  payLocals(b, local)
}
// Upkeep of the homes is paid out of residents' deposits, and out of rents
// and fees not yet handed to them if those run short.
export function chargeHomes(b: Base, bills: Record<string, number>) {
  const due = bills[dome] ?? 0
  const groups = b.households?.groups
  if (!due || !groups) return
  let savings = 0
  for (const g of groups) savings += Math.max(0, g.savings)
  const paid = Math.min(due, savings)
  if (paid > 0)
    for (const g of groups)
      g.savings -= (paid * Math.max(0, g.savings)) / savings
  if (due > paid) b.dividends = Math.max(0, (b.dividends ?? 0) - due + paid)
}
export function payLocals(b: Base, amount: number) {
  if (amount > 0) b.dividends = (b.dividends ?? 0) + amount
}

// Catalogue positions only. Reuse the prefix filled during this closing.
const shipments = new Uint8Array(40)
const arrivals = new Uint8Array(40)

// Goods that no local maker owns belong to the merchants who shipped them in.
// Their purchase and duty were funded at dispatch. After loan repayment,
// residents share what remains once the goods have been sold.
// Exports that no maker entered in its books were theirs as well.
export function settleMerchants(b: Base, f: Faction, w?: World) {
  const p = b.plant!
  const s = b.enterpriseStock
  const loaded = s?.loaded,
    landed = s?.landed
  const cargoLedger = loaded || landed
  let sales = -(p.ownSales ?? 0)
  let sent = 0,
    received = 0
  // Record non-empty rows while valuing domestic sales. Post shipments
  // next, then settle arrivals, including payments without a current load.
  for (let i = 0; i < 40; i++) {
    sales +=
      Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)) *
      (p.salePrice?.[i] || p.price[i])
    if (s?.shipped?.[i]) shipments[sent++] = i
    if (cargoLedger && (loaded?.[i] || landed?.[i] || s?.paid?.[i]))
      arrivals[received++] = i
  }
  p.ownSales = 0
  if (s) {
    for (let j = 0; j < sent; j++) {
      const i = shipments[j]
      sales += s.shipped[i] * (p.salePrice?.[i] || p.price[i])
      s.shipped[i] = 0
      if (s.direct) s.direct[i] = 0
    }
    for (let j = 0; j < received; j++) {
      const i = arrivals[j]
      // Goods without a local maker, or whose maker has closed meanwhile.
      const cargo = settleCargo(s, i, 0, 0)
      if (cargo?.cost || cargo?.sold) {
        const name = facilityName(b, i)
        const x = name ? b.businesses?.[name] : undefined
        const amount = cargo.sold * (p.salePrice?.[i] || p.price[i])
        if (x?.state === '閉鎖') settleEstate(b, f, name!, x, amount)
        else sales += amount
      }
      if (s.paid?.[i]) {
        sales += s.paid[i] * (p.salePrice?.[i] || p.price[i])
        s.paid[i] = 0
      }
    }
  }
  const revenue = Math.max(0, sales)
  b.merchants = (b.merchants ?? 0) + revenue
  payOffice(b, revenue)
  if (b.merchants > 0 && f.bank) collectPurchase(b, f.bank)
  settleInfrastructure(b)
  if (w?.external) collectExternal(w, b)
  if (b.office?.last?.spaceFee) settleSpaceFreight(b)
  if (b.merchants <= 0) return
  const desk = b.businesses?.商社
  if (desk && desk.state !== '閉鎖' && desk.profit > 0 && !desk.arrears) {
    const buffer = (desk.payroll ?? 0) + (b.office?.last?.imports ?? 0)
    const retained = Math.min(
      b.merchants,
      desk.profit * 0.25,
      Math.max(0, buffer - desk.reserves),
    )
    desk.reserves += retained
    b.merchants -= retained
  }
  payLocals(b, b.merchants)
  b.merchants = 0
}
// Nobody lives at a robotic site. Its owners are residents of the capital.
export function remit(w: World, b: Base) {
  if (!b.unmanned || !b.dividends) return
  const home = w.bases[w.factions[b.ownerId].capitalId]
  if (home?.households) payLocals(home, b.dividends)
  b.dividends = 0
}
