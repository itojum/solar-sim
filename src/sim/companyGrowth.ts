import { investCompanies } from './companyGrowthWasm'
import { takeStake } from './companyRightsWasm'
import { engine } from '../wasm/engine'
import { closePerformance } from './performanceWasm'
import { rateGroup } from './companyWasm'
import { valuesOf, reviewManagement } from './companyValues'
import { resolveBranches, type BranchView } from './companyReports'
import { ownerLot, refreshCapacity, shareOf, type Lot, type Workshop } from './plots'
import type { Service } from './services'
import {
  companyCredit,
  drawCompany,
  equipmentCredit,
  drawEquipment,
  withLoanIndex,
} from './credit'
import { companyBudget, branchLimit } from './companyCapital'
import { START_DAY } from './core'
import { allowed, buyPlots, note, type BranchRight, type Company } from './companies'
import { products } from './products'
import { factoryItems } from './factories'
import { takeMaterial } from './building'
import { install } from './capital'
import { extension } from './basicCatalog'
import { investmentPlan } from './investmentCash'
import { installed } from './industry'
import { material } from './materialId'
import type { Base, Business, World } from './types'

export type MonthlySample = [number, number, number, number]
export type Stake = { holder: string; paid: number; dividends: number }
function sample(w: World, f: Company, rows: BranchView[]): MonthlySample {
  let profit = 0,
    sales = 0,
    paid = 0,
    delivery = 0,
    n = 0
  for (let i = 0; i < f.branches.length; i++) {
    const r = f.branches[i]
    if (r.name !== f.specialty) continue
    n++
    const { b, p, x, l } = rows[i]
    if (!l || !x || l.stopped || !b.plant || !allowed(w, f, b)) continue
    sales += l.sales
    profit += l.result
    paid += (l.employer?.arrears ?? x.arrears) ? 0 : 1
    if (p!.item < 0) {
      const m = b.serviceMarket?.[r.name as keyof typeof b.serviceMarket]
      delivery += m?.orders
        ? Math.min(1, m.served / m.orders)
        : Number(l.sales > 0)
      continue
    }
    const plan = b.plant.plan?.[p!.item] ?? 0
    delivery += plan > 0 ? Math.min(1, b.plant.made[p!.item] / plan) : 0
  }
  // Sales and profit come from local goods accounts, never capital transfers.
  return [
    sales > 0 ? Math.max(-1, Math.min(1, profit / sales)) : 0,
    paid / Math.max(n, 1),
    delivery / Math.max(n, 1),
    Math.max(0, Math.min(1, (f.cash - (f.debt ?? 0)) / f.capital)),
  ]
}
const reasons = ['利益率', '賃金支払', '計画達成率', '資金余力'].map((metric) => [
  metric + 'は同業並み',
  metric + 'が同業以上',
  metric + 'が同業未満',
])
function peerReason(key: number, largest: number) {
  return reasons[key][largest === 0 ? 0 : largest > 0 ? 1 : 2]
}
export function rateCompanies(firms: Company[]) {
  const peers = new Map<string, Company[]>()
  for (const f of firms) {
    f.score = undefined
    f.reason = undefined
    if (f.samples?.length !== 12) continue
    const group = peers.get(f.specialty)
    if (group) group.push(f)
    else peers.set(f.specialty, [f])
  }
  // Plain numbers only. Each industry overwrites every row it reads.
  const rows: number[] = []
  const means = [0, 0, 0, 0]
  for (const group of peers.values()) {
    if (group.length < 3) continue
    if (engine?.world) {
      const results = rateGroup(engine.world.run, group)
      for (let k = 0; k < group.length; k++) {
        const { key, largest, score } = results[k]
        group[k].reason = peerReason(key, largest)
        group[k].score = score
      }
      continue
    }
    // Preserve the chronological sums and peer order, including ties.
    means.fill(0)
    for (let k = 0; k < group.length; k++) {
      const start = k * 4
      let margin = 0, wages = 0, delivery = 0, cash = 0
      for (const sample of group[k].samples!) {
        margin += sample[0]
        wages += sample[1]
        delivery += sample[2]
        cash += sample[3]
      }
      rows[start] = margin / 12
      rows[start + 1] = wages / 12
      rows[start + 2] = delivery / 12
      rows[start + 3] = cash / 12
      for (let i = 0; i < 4; i++) means[i] += rows[start + i]
    }
    for (let i = 0; i < 4; i++) means[i] /= group.length
    for (let k = 0; k < group.length; k++) {
      const f = group[k]
      let key = 0,
        largest = 0,
        sum = 0
      for (let i = 0; i < 4; i++) {
        const delta = rows[k * 4 + i] - means[i]
        sum += delta
        if (Math.abs(delta) > Math.abs(largest)) {
          largest = delta
          key = i
        }
      }
      f.reason = peerReason(key, largest)
      f.score = Math.max(0, Math.min(100, Math.round(50 + sum * 25)))
    }
  }
}
export function subscribeCompany(
  w: World,
  f: Company,
  target: Company,
  price: number,
) {
  if (engine?.world) return takeStake(engine.world,w,f,target,price)
  const home = w.bases[target.home]
  if (
    !home ||
    target.closed ||
    f.closed ||
    f === target ||
    !allowed(w, f, home) ||
    !(price > 0 && price <= companyBudget(f)) ||
    target.stake ||
    f.stake?.holder === target.id
  )
    return false
  target.stake = { holder: f.id, paid: price, dividends: 0 }
  target.cash += price
  f.cash -= price
  f.invested += price
  f.minorities = (f.minorities ?? 0) + 1
  note(
    w,
    f,
    home,
    (target.identity?.name ?? target.specialty + '社') + 'に少数出資',
  )
  return true
}
export function linkedIndustry(item: number, other: number) {
  return (
    !!products[item] &&
    !!products[other] &&
    item !== other &&
    (products[item].recipe.some(([i]) => i === other) ||
      products[other].recipe.some(([i]) => i === item))
  )
}

type Opportunity = {
  b: Base
  name: string
  item: number
  shop: Business
  plot: Workshop
  free?: Lot
  cost: number
  entryReturn: number
}

function eligible(f: Company) {
  return f.score == null
    ? f.samples?.length === 12 && !f.samples.some((v) => v[0] <= 0 || v[1] < 1)
    : !(f.score < 50)
}

// Build each specialty's ordered list in a single pass over the workshops.
// A mature service can attract all industries, while a service investor can
// diversify into any mature workshop. Own lines always retain precedence
// at their original position, even if the diversification tests fail.
function opportunities(w: World, investors: Company[], customers: number[][]) {
  const lists = new Map<string, Opportunity[]>()
  // A mature service is considered by every specialty. Retain the target
  // lists directly so this nested loop needs no map entries or key lookups.
  const all: Opportunity[][] = []
  const linked: Opportunity[][][] = []
  const services: Opportunity[][] = []
  for (const { specialty } of investors) {
    if (lists.has(specialty)) continue
    const list: Opportunity[] = []
    lists.set(specialty, list)
    all.push(list)
    const core = factoryItems(specialty)[0]
    if (core == null) {
      services.push(list)
      continue
    }
    const related = new Set(customers[core])
    for (const [input] of products[core].recipe) related.add(input)
    related.delete(core)
    for (const item of related) (linked[item] ??= []).push(list)
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!b.plant || b.blockade || b.status === 'abandoned' || b.status === 'evacuating') continue
    for (const name in b.plots) {
      const plot = b.plots[name]
      if (plot.last !== w.day || !(plot.streak >= 6) || plot.pledged) continue
      const shop = b.businesses?.[name]
      if (!shop) continue
      const item = plot.item
      // This investment round cannot change the book price or the profit
      // already posted. A buyer can reduce the cooperative's units but
      // must leave at least one. Hold the lot itself, never a unit count.
      const free = plot.lots.find((l) => !l.owner && !l.operating)
      const cost = plot.book * 0.1
      const entryReturn = (0.05 * shop.profit) / cost
      const site = { b, name, item, shop, plot, free, cost, entryReturn }
      const own = lists.get(name)
      own?.push(site)
      // Only construction materials can be drawn down by an earlier
      // investment. Recheck their shortage at each investor's turn.
      if (shop.arrears || shop.subsidy || shop.losses || !(shop.profit > 0) ||
          (item >= 0 ? item !== material && !(b.plant.stock[item] < b.plant.target[item]) : !(shop.revenue! > 0))) continue
      if (item < 0 && plot.streak >= 24) {
        for (let i = 0; i < all.length; i++) if (all[i] !== own) all[i].push(site)
      } else {
        const peers = linked[item]
        if (peers) for (const list of peers) if (list !== own) list.push(site)
        if (plot.streak >= 24)
          for (const list of services) if (list !== own) list.push(site)
      }
    }
  }
  return lists
}

// Index issuers by the goods that consume their product. Append in company
// order (not recipe order) because the first equal return wins. Purchases
// change ownership and cash. Last period's income, capital and branch
// losses stay fixed. A new branch always starts with zero losses.
type Offer = { target: Company; price: number; gain: number }
function industryIndex(live: Company[]) {
  const customers: number[][] = []
  for (let i = 0; i < products.length; i++)
    for (const [item] of products[i].recipe)
      (customers[item] ??= []).push(i)
  const suppliers: Offer[][] = []
  for (const target of live) {
    const uses = customers[factoryItems(target.specialty)[0]]
    if (!uses || target.stake) continue
    const price = target.capital * 0.1
    const gain = ((target.lastIncome ?? 0) * 0.1) / price
    if (!(gain * 120 > 1) || target.branches.some((r) => r.losses)) continue
    const offer = { target, price, gain }
    for (const product of uses) (suppliers[product] ??= []).push(offer)
  }
  return { suppliers, customers }
}

// Compare sites without capturing each lot and branch in a callback.
// Execute only the winner, after supplier stakes have competed as well.
type Investment =
  | { kind: 'stake'; target: Company; price: number }
  | { kind: 'entry'; site: Opportunity; cost: number }
  | {
      kind: 'extension'
      site: Opportunity
      lot: Lot
      branch: BranchRight
      units: number
      cost: number
      borrowed: number
      service: boolean
    }

function reinvest(w: World, f: Company, suppliers: Offer[], sites: Opportunity[]) {
  const budget = companyBudget(f)
  const v = valuesOf(w.seed, f)
  const horizon = 96 + 0.48 * v.horizon
  const relatedWeight = 0.55 + 0.004 * v.diversity
  const limit = budget + companyCredit(w, f) * (1 - v.caution / 100)
  if (!(limit > 0)) return
  let best = 0
  let winner: Investment | undefined
  const canEnter = f.branches.length < branchLimit(f)
  const entryWeight = 0.8 + 0.004 * v.expansion
  const scale = 1 / (1 + 0.05 * f.branches.length)
  const home = w.bases[f.home]
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i]
    const { b, name, item, shop: x, plot: p, free } = site
    const related = name !== f.specialty
    if (!b.plant) continue
    if (related && item === material && !(b.plant.stock[item] < b.plant.target[item])) continue
    const lot = free && p.lots.length === 1 ? undefined : ownerLot(p, f.id)
    if (lot) {
      if (!allowed(w, f, b)) continue
      let r: BranchRight | undefined
      for (const t of f.branches)
        if (t.base === b.id && t.name === name) {
          r = t
          break
        }
      if (
        !r ||
        r.losses ||
        r.finance ||
        r.defaulted ||
        lot.operating ||
        lot.stopped ||
        !(lot.result > 0) ||
        (lot.employer?.arrears ?? x.arrears) ||
        x.subsidy ||
        b.damage > 0.1 ||
        (b.maintenancePaid ?? 1) < 1
      )
        continue
      // An expansion adds 5% of the original line to this operator alone.
      const increment =
        (extension * lot.result) / (shareOf(p, lot) * (1 + (x.expansion ?? 0)))
      const market = b.serviceMarket?.[name as Service]
      const office = name === 'オフィス' ? b.businessOffice : undefined
      const service = !!(market || office)
      let cost = 0,
        units = 0,
        gain = increment
      if (service) {
        const unmet = market
          ? Math.max(0, market.orders - market.served) * market.price
          : Math.max(0, office!.demand - office!.purchases)
        gain = Math.min(gain, unmet)
        cost = (x.capacity ?? 0) * (0.1875 + 0.125 * (x.expansion ?? 0))
        units = cost / b.plant.price[material]
      } else if (item >= 5) {
        cost = investmentPlan(b, x, item)
        units = installed(b) * 0.019
      }
      if (!(
        cost > 0 &&
        units > 0 &&
        gain * horizon >= cost &&
        b.plant.stock[material] >= units
      ))
        continue
      const borrowed = Math.max(0, cost - budget)
      if (
        borrowed > 0 &&
        (borrowed > (0.45 - 0.003 * v.caution) * cost || borrowed > equipmentCredit(w, f, r))
      )
        continue
      const yieldRate =
        ((gain - (borrowed * (w.factions[b.ownerId].bank?.rate ?? 0)) / 12) /
          cost) *
        (1.2 - 0.004 * v.expansion) *
        (related ? relatedWeight : 1)
      if (yieldRate > best) {
        best = yieldRate
        winner = {
          kind: 'extension', site, lot, branch: r, units, cost, borrowed, service,
        }
      }
    } else if (canEnter && (free?.units ?? 0) > 1) {
      const cost = site.cost
      if (!(cost > 0 && cost <= (related ? budget : limit))) continue
      const yieldRate =
        site.entryReturn *
        entryWeight *
        (b.ownerId === f.country ? 1 : 0.8) *
        (b.bodyId === home.bodyId ? 1 : 0.65) *
        scale *
        (related ? relatedWeight : 1)
      // Only a bid that can take the lead needs a diplomatic check.
      if (yieldRate > best && yieldRate * horizon > 1 && allowed(w, f, b)) {
        best = yieldRate
        winner = { kind: 'entry', site, cost }
      }
    }
  }
  for (const { target, price, gain } of suppliers) {
    if (
      price <= budget &&
      gain > best &&
      target !== f &&
      !target.stake &&
      f.stake?.holder !== target.id &&
      allowed(w, f, w.bases[target.home])
    ) {
      best = gain
      winner = { kind: 'stake', target, price }
    }
  }
  if (!winner) return
  if (winner.kind === 'stake') {
    subscribeCompany(w, f, winner.target, winner.price)
    return
  }
  const { cost, site } = winner
  const { b, name, shop: x, plot: p } = site
  if (winner.kind === 'entry') {
    if (cost > budget && !drawCompany(w, f, cost - budget)) return
    buyPlots(w, f, b, name, 1)
    return
  }
  const { branch, lot, units, borrowed, service } = winner
  if (!(b.plant!.stock[material] >= units)) return
  if (borrowed && !drawEquipment(w, f, branch, borrowed)) return
  takeMaterial(b, units)
  f.cash -= cost - borrowed
  f.invested += cost - borrowed
  install(b, x, cost, extension, service)
  const equipment = (lot.equipment ??= { lines: 0, value: 0 })
  equipment.lines += extension
  equipment.value += cost
  refreshCapacity(p, x)
  f.extensions = (f.extensions ?? 0) + 1
  note(
    w,
    f,
    b,
    name + (borrowed ? 'の設備を現地融資で増設' : 'の設備を増設'),
  )
}
function performanceTS(w: World, live: Company[], portfolios?: BranchView[][]) {
  for (let i = 0; i < live.length; i++) {
    const f = live[i]
    const rows = (f.samples ??= [])
    rows.push(sample(w, f, portfolios?.[i] ?? resolveBranches(w, f)))
    if (rows.length > 12) rows.shift()
    const s = f.stake
    if (!s) continue
    const owner = w.companies?.[s.holder]
    if (!owner || owner.closed) {
      delete f.stake
      continue
    }
    if (!allowed(w, owner, w.bases[f.home])) continue
    const dividend = Math.max(
      0,
      Math.min(
        f.cash - (f.debt ?? 0) - f.capital * 0.25,
        (f.lastIncome ?? 0) * 0.1,
      ),
    )
    f.cash -= dividend
    owner.cash += dividend
    owner.received += dividend
    s.dividends += dividend
  }
  rateCompanies(live)
}

export function growCompanies(w: World, live: Company[], portfolios?: BranchView[][]) {
  if (engine?.world) closePerformance(engine.world, w, live, peerReason)
  else performanceTS(w, live, portfolios)
  if ((w.day - START_DAY) % 360 === 0) {
    if (engine?.world) return investCompanies(engine.world, w, live)
    for (const f of live) reviewManagement(w.seed, w.day, f)
    const investors = live.filter(eligible)
    if (!investors.length) return
    const { suppliers, customers } = industryIndex(live)
    const candidates = opportunities(w, investors, customers)
    // Each successful purchase can append a loan for the next investor.
    withLoanIndex(() => {
      for (const f of investors) {
        const core = factoryItems(f.specialty)[0]
        reinvest(w, f, suppliers[core] ?? [], candidates.get(f.specialty)!)
      }
    })
  }
}
