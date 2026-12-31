import { workplaces, workplaceRange, workplaceStateAt } from './workplaces'
import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { engine } from '../wasm/engine'
import { buildPayment } from './buildPayment'
import { upkeepFactor } from './vintage'
import { resources, YEAR } from './core'
import {
  borrowForHomes,
  borrowForProject,
  homeCredit,
  projectCredit,
} from './credit'
import { subscribe } from './equity'
import { material } from './materialId'
import type { Base, Business, Faction, Goods, World } from './types'

// Reference prices of the five raw goods and of construction material.
// Designs are drawn up in raw goods; the site orders finished material of
// the same reference value, whose cost already includes the builders' trades.
const raw = { water: 1, metal: 2.1, energy: 0.55, food: 1.6, fuel: 2.2 }
const finished = 6.7
// The old designs were pure raw goods. Finished parts waste far less, and
// their price already carries smelting, transport and the workers' wages.
const prefab = 0.2
// The last bolts are not a separate contract. Without this, a site that can
// only ever afford part of what remains would approach the end forever.
export const isDone = (done: number, months: number) => done >= 0.99 * months
export function materialUnits(design: Goods) {
  let value = 0
  for (const r of resources) value += design[r] * raw[r]
  return (prefab * value) / finished
}
// Turn stored raw goods into finished material of the same reference value.
export function convertStores(b: Base, units: number) {
  const goods = ['metal', 'energy'] as const
  let value = 0
  for (const r of goods) value += b.stock[r] * raw[r]
  const share = value > 0 ? Math.min(0.5, (units * finished) / value) : 0
  for (const r of goods) b.stock[r] -= share * b.stock[r]
  return (share * value) / finished
}
type Job = { cost: Goods; units?: number }
// Projects saved by older versions carry only the raw design.
export const jobUnits = (job: Job) => job.units ?? materialUnits(job.cost)

// A bankrupt plant leaves its building behind. It decays from the day it
// closes and is a ruin after forty years. Whoever reopens it has to buy
// material for the decayed share.
const lifetime = 40 * YEAR
export const isRuin = (x: Business, day: number) =>
  jobFields.stateCode(x) === jobFields.closedState && day - (x.closedDay ?? day) >= lifetime
export function standing(x: Business | undefined, day: number) {
  if (!x || jobFields.stateCode(x) !== jobFields.closedState || x.converted || x.closedDay === undefined) return 0
  return Math.max(0, 1 - (day - x.closedDay) / lifetime)
}
export const siteUnits = (job: Job & { standing?: number }) =>
  jobUnits(job) * (1 - (job.standing ?? 0))

// Who will own the finished work: residents, the firm that opens in a new
// factory, or the firm that runs a utility. A district belongs to the public.
export type Client =
  | { homes: true }
  | { factory: string }
  | { utility: string }
  | { district: true }

const homeShare = 0.025
// Firms keep working capital and spread their own payment over several months.
const spare = (x: Business, state: number) =>
  state === jobFields.runningState && !x.arrears
    ? 0.25 * Math.max(0, x.reserves - 0.45 * (branchFacts.capacity(x) ?? 0))
    : 0

// A purchase settles synchronously. No bids outlive this call. Keep the
// original iteration and rounding order, including zero contributions.
let offers = new Float64Array(64)
function contribute(x: Business, amount: number) {
  x.reserves -= amount
  x.reinvested = (x.reinvested ?? 0) + amount
}

function factoryEquity(b: Base, remaining: number) {
  const sites = workplaces(b.businesses)
  const range = workplaceRange(sites)
  if (offers.length < sites.length) offers = new Float64Array(sites.length * 2)
  let cash = 0
  for (let i = 0; i < sites.length; i++) {
    const state = workplaceStateAt(sites, i, range)
    const amount = spare(sites[i].shop, state)
    offers[i] = amount
    cash += amount
  }
  const own = Math.min(remaining, cash)
  if (own > 0)
    for (let i = 0; i < sites.length; i++)
      contribute(sites[i].shop, (offers[i] * own) / cash)
  return own
}

export function takeStock(b: Base, item: number, units: number) {
  const p = b.plant!
  if (p.stock[item] < units) return false
  p.stock[item] -= units
  // Bought outside the monthly market. The maker books it at the next sale.
  if (b.enterpriseStock) b.enterpriseStock.shipped[item] += units
  return true
}
export const takeMaterial = (b: Base, units: number) =>
  takeStock(b, material, units)

// Buy this month's material at the port. The owner pays from spare cash and
// a loan; the public works appropriation covers what is left of it. The work
// advances by the share that was both in stock and paid for.
export function buyMaterial(
  w: World,
  b: Base,
  f: Faction,
  client: Client,
  units: number,
) {
  if (engine?.world) return buildPayment(engine.world, w, b, f, client, units)
  const p = b.plant!
  // Settlers build with what they brought before they buy anything.
  const brought = Math.min(units, b.kit ?? 0)
  if (brought > 0) {
    b.kit! -= brought
    if (!(b.kit! > 1e-9)) b.kit = undefined
  }
  const wanted = units - brought
  const price = p.salePrice?.[material] || p.price[material]
  const bill = Math.min(wanted, p.stock[material]) * price
  // A plant closed only lately is still intact and needs no material to open.
  if (!(units > 0)) return 1
  if (!(bill > 0)) return brought / units
  const a = p.warrant
  const room = Math.max(
    0,
    Math.min(p.buildGrant ?? 0, (a?.works ?? 0) - (a?.civil ?? 0)),
  )
  let own = 0,
    loan = 0,
    shares = 0
  if ('homes' in client) {
    const groups = b.households?.groups ?? []
    const free = (g: (typeof groups)[number]) =>
      homeShare * Math.max(0, g.savings - 3 * g.spent)
    let savings = 0
    for (const g of groups) savings += free(g)
    own = Math.min(bill, savings)
    loan = Math.min(bill - own, own * 4, homeCredit(b, f))
    if (own > 0) for (const g of groups) g.savings -= (free(g) * own) / savings
    if (loan > 0) borrowForHomes(b, f, loan)
  } else if (!('district' in client)) {
    const opening = 'factory' in client
    const name = opening ? client.factory : client.utility
    const project = opening
      ? b.factoryProjects?.find((project) => project.name === name)
      : undefined
    if (!project?.unbanked)
      loan = Math.min(0.6 * bill, projectCredit(b, f, name, opening))
    // Local firms with idle cash put up the equity of a new factory.
    const x = b.businesses?.[name]
    if (opening) own = factoryEquity(b, bill - loan)
    else if (x) {
      const cash = spare(x, jobFields.stateCode(x))
      own = Math.min(bill - loan, cash)
      if (own > 0) contribute(x, (cash * own) / cash)
    }
    if (loan > 0) borrowForProject(b, f, name, loan)
    // Funds buy shares in a factory about to open or a firm that earns.
    const holder = opening
      ? project
      : x &&
          jobFields.stateCode(x) !== jobFields.closedState &&
          !x.arrears &&
          (branchFacts.earningsTrend(x) ?? 0) > 0
        ? x
        : undefined
    if (holder) {
      const sale = subscribe(w, f, bill - own - loan, holder.outside)
      shares = sale.paid
      if (sale.held) holder.outside = sale.held
    }
  }
  const grant = Math.min(room, bill - own - loan - shares)
  if (grant > 0) {
    a!.civil = (a!.civil ?? 0) + grant
    p.buildGrant! -= grant
    p.publicOrders = (p.publicOrders ?? 0) + grant
  }
  p.privateOrders = (p.privateOrders ?? 0) + own + loan + shares
  if (b.infrastructure)
    b.infrastructure.worksPaid =
      (b.infrastructure.worksPaid ?? 0) + own + loan + shares + grant
  const bought = (own + loan + shares + grant) / price
  p.stock[material] = Math.max(0, p.stock[material] - bought)
  p.used[material] += bought
  return (brought + bought) / units
}

// Material in one city dwelling, per resident. Half a century of wear takes
// all of it, so owners replace a 600th every month. Domes have their own
// upkeep bill. While material is dear they skip repairs, and
// do not catch up later.
export const dwelling = 0.265
export function homeRepairs(b: Base) {
  const p = b.plant
  if (b.kind !== 'city' || !p || !b.households || b.blockade) return 0
  const cost = p.productionCost?.[material]
  if (!cost) return 0
  const dear = p.price[material] / cost
  // Vacant rooms still share the roof and utility connections.
  const load = b.population + 0.2 * Math.max(0, b.capacity - b.population)
  return (
    ((load * dwelling) / 600) *
    upkeepFactor(b.vintage, b.vintage?.housing) *
    (b.openingContracts
      ? Math.max(0, Math.min(1, 2 - dear))
      : 1 / (1 + Math.max(0, dear - 1) ** 2))
  )
}
// Residents pay out of savings beyond one month of spending. Building sites
// have been served by then.
export function repairHomes(b: Base) {
  const homes = b.kind === 'city' ? b.housing : undefined
  if (homes) homes.condition = Math.max(0.6, homes.condition - 1 / 600)
  const p = b.plant
  const units = Math.min(homeRepairs(b), p?.stock[material] ?? 0)
  if (!p || !(units > 0)) return
  const price = p.salePrice?.[material] || p.price[material]
  const groups = b.households!.groups
  const free = (g: (typeof groups)[number]) =>
    0.1 * Math.max(0, g.savings - g.spent)
  let savings = 0
  for (const g of groups) savings += free(g)
  const paid = Math.min(units * price, savings)
  if (!(paid > 0)) return
  for (const g of groups) g.savings -= (free(g) * paid) / savings
  const bought = Math.min(p.stock[material], paid / price)
  if (homes)
    homes.condition = Math.min(
      1,
      homes.condition +
        (1.25 * bought) /
          (dwelling *
            Math.max(
              1,
              b.population + 0.2 * Math.max(0, b.capacity - b.population),
            )),
    )
  p.stock[material] -= bought
  p.used[material] += bought
  if (b.infrastructure)
    b.infrastructure.worksPaid = (b.infrastructure.worksPaid ?? 0) + paid
  p.privateOrders = (p.privateOrders ?? 0) + paid
}
