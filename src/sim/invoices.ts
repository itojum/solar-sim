import { collectExternal } from './externalCredit'
import { payOffice, settleSpaceFreight } from './merchantOffice'
import { settleInfrastructure } from './infrastructure'
import { orderOfficeWork } from './businessOffice'
import type { Branch } from './firmBranches'
import { settleCargo } from './sales'
import { diggingAt } from './ore'
import { facilityName } from './factories'
import { dome } from './habitat'
import { resources } from './core'
import { equipmentUpkeep, factoryUpkeep, maintenanceUnits } from './facilities'
import { refiningInput } from './industry'
import { material } from './materialId'
import { collectPurchase, settleEstate } from './credit'
import type { Base, Faction, World } from './types'

// Upkeep units of each owner. They are the same for every good on one bill.
type Weights = { total: number; names: string[]; units: number[] }
function upkeepWeights(b: Base): Weights {
  const names: string[] = [],
    units: number[] = []
  for (let j = 0; j < b.facilities.length; j++) {
    const n = equipmentUpkeep(b, j)
    if (!n) continue
    names.push(j === 5 ? '造船所' : b.facilities[j].type)
    units.push(n)
  }
  for (const name of b.factories ?? []) {
    names.push(name)
    units.push(factoryUpkeep(b, name))
  }
  return { total: Math.max(1e-9, maintenanceUnits(b)), names, units }
}
// Every owner pays for the upkeep of its own equipment.
function splitUpkeep(b: Base, upkeep: number, weights: Weights, add: Add) {
  if (!(upkeep > 0)) return
  const { names, units } = weights
  const unit = upkeep / weights.total
  let left = upkeep
  for (let j = 0; j < names.length; j++) {
    const share = unit * units[j]
    add(names[j], share)
    left -= share
  }
  // Homes and common areas belong to the residents.
  add(b.habitat?.type ?? b.facilities[3].type, Math.max(0, left))
}

// The daily meter adds up what every basic facility drew and what the whole
// site used for upkeep, and the lots of metal carry that total. Split it into
// the actual users: upkeep by equipment, the rest by each process's own needs.
function meteredBills(
  b: Base,
  i: number,
  total: number,
  weights: Weights,
  add: Add,
) {
  const p = b.plant!,
    r = resources[i]
  const upkeep = Math.min(
    total,
    (b.maintenance?.[r] ?? 0) * (b.maintenancePaid ?? 1),
  )
  splitUpkeep(b, upkeep, weights, add)
  const c = b.cycles,
    g = b.grid
  const usable = g ? g.solar + g.firm : 0
  const needs = [0, 0, 0, 0, 0]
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
  if (!(sum > 0)) add(facilityName(b, 1)!, rest)
  else
    for (let j = 0; j < 5; j++)
      if (needs[j]) add(facilityName(b, j)!, (rest * needs[j]) / sum)
}
type Add = (name: string, units: number) => void

// Materials drawn by each facility this month, at the price the seller got.
// Valid until an operating rate, a price or a lot changes.
export function materialBills(b: Base) {
  const p = b.plant!,
    lots = p.inputLots ?? []
  const bills: Record<string, number> = {}
  const weights = upkeepWeights(b)
  for (let k = 0; k < lots.length; k += 3) {
    const out = lots[k],
      item = lots[k + 1]
    const price = p.salePrice?.[item] || p.price[item]
    const add: Add = (name, units) => {
      bills[name] = (bills[name] ?? 0) + units * price
    }
    if (out === 1 && item < 5) {
      meteredBills(b, item, lots[k + 2], weights, add)
      continue
    }
    const name = facilityName(b, out)
    if (name) add(name, lots[k + 2])
  }
  const price = p.salePrice?.[material] || p.price[material]
  splitUpkeep(b, b.repairs?.used ?? 0, weights, (name, units) => {
    bills[name] = (bills[name] ?? 0) + units * price
  })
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
  if (order > 0) {
    if (branches?.length)
      for (const { site, weight } of branches)
        orderOfficeWork(site, order * weight, clientName)
    else orderOfficeWork(b, order, clientName)
  }
  payLocals(b, Math.max(0, other - order))
  return Math.max(0, -other)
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

// Goods that no local maker owns belong to the merchants who shipped them in.
// Their purchase and duty were funded at dispatch. After loan repayment,
// residents share what remains once the goods have been sold.
// Exports that no maker entered in its books were theirs as well.
export function settleMerchants(b: Base, f: Faction, w?: World) {
  const p = b.plant!
  let sales = -(p.ownSales ?? 0)
  for (let i = 0; i < 40; i++)
    sales +=
      Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)) *
      (p.salePrice?.[i] || p.price[i])
  p.ownSales = 0
  const shipped = b.enterpriseStock?.shipped
  if (shipped)
    for (let i = 0; i < 40; i++) {
      if (!shipped[i]) continue
      sales += shipped[i] * (p.salePrice?.[i] || p.price[i])
      shipped[i] = 0
      if (b.enterpriseStock?.direct) b.enterpriseStock.direct[i] = 0
    }
  const s = b.enterpriseStock
  if (s?.loaded || s?.landed)
    for (let i = 0; i < 40; i++) {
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
  b.merchants = (b.merchants ?? 0) + Math.max(0, sales)
  payOffice(b, Math.max(0, sales))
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
