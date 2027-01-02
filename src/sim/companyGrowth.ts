import * as branchFacts from './branchFacts'
import { investCompanies } from './companyGrowthWasm'
import { takeStake } from './companyRightsWasm'
import { engine } from '../wasm/engine'
import { closePerformance } from './performanceWasm'
import { rateGroup } from './companyWasm'
import { valuesOf, reviewManagement } from './companyValues'
import { refreshCapacity, shareOf, type Lot, type Workshop } from './plots'
import type { Service } from './services'
import {
  investmentExposure,
  companyCredit,
  drawCompany,
  equipmentCredit,
  drawEquipment,
} from './credit'
import { companyBudget, branchLimit } from './companyCapital'
import { wholeRights } from './plotRecords'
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
function sample(w: World, f: Company): MonthlySample {
  let profit = 0,
    sales = 0,
    paid = 0,
    delivery = 0,
    n = 0
  for (const r of f.branches) {
    if (r.name !== f.specialty) continue
    n++
    const b = w.bases[r.base],
      p = b?.plots?.[r.name],
      x = b?.businesses?.[r.name]
    const l = p?.lots.find((v) => v.owner === f.id)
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
function peerReason(key: number, largest: number) {
  return (
    ['利益率', '賃金支払', '計画達成率', '資金余力'][key] +
    (largest === 0
      ? 'は同業並み'
      : largest > 0
        ? 'が同業以上'
        : 'が同業未満')
  )
}
export function rateCompanies(firms: Company[]) {
  const peers = new Map<string, Company[]>()
  for (const f of firms) {
    f.score = undefined
    f.reason = undefined
    if (f.samples?.length !== 12) continue
    const group = peers.get(f.specialty) ?? []
    group.push(f)
    peers.set(f.specialty, group)
  }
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
    const rows = new Float64Array(group.length * 4)
    const means = [0, 0, 0, 0]
    for (let k = 0; k < group.length; k++) {
      const start = k * 4
      for (const sample of group[k].samples!)
        for (let i = 0; i < 4; i++) rows[start + i] += sample[i]
      for (let i = 0; i < 4; i++) means[i] += rows[start + i] / 12
    }
    for (let i = 0; i < 4; i++) means[i] /= group.length
    for (let k = 0; k < group.length; k++) {
      const f = group[k]
      let key = 0,
        largest = 0,
        sum = 0
      for (let i = 0; i < 4; i++) {
        const delta = rows[k * 4 + i] / 12 - means[i]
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
  const linked: string[][] = []
  const services: string[] = []
  for (const { specialty } of investors) {
    if (lists.has(specialty)) continue
    lists.set(specialty, [])
    const core = factoryItems(specialty)[0]
    if (core == null) {
      services.push(specialty)
      continue
    }
    const related = new Set(customers[core])
    for (const [input] of products[core].recipe) related.add(input)
    related.delete(core)
    for (const item of related) (linked[item] ??= []).push(specialty)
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
      const site = { b, name, item, shop, plot }
      lists.get(name)?.push(site)
      // Only construction materials can be drawn down by an earlier
      // investment. Recheck their shortage at each investor's turn.
      if (
        shop.arrears ||
        shop.subsidy ||
        branchFacts.losses(shop) ||
        !(branchFacts.profit(shop) > 0) ||
        (item >= 0
          ? item !== material && !(b.plant.stock[item] < b.plant.target[item])
          : !(branchFacts.revenue(shop)! > 0))
      )
        continue
      if (item < 0 && plot.streak >= 24) {
        for (const [key, list] of lists) if (key !== name) list.push(site)
      } else {
        const peers = linked[item]
        if (peers) for (const key of peers) if (key !== name) lists.get(key)!.push(site)
        if (plot.streak >= 24)
          for (const key of services) if (key !== name) lists.get(key)!.push(site)
      }
    }
  }
  return lists
}

// Index issuers by the goods that consume their product. Append in company
// order (not recipe order) because the first equal return wins. Purchases
// change cash and stakes during the pass, so only index the product links.
function industryIndex(live: Company[]) {
  const customers: number[][] = []
  for (let i = 0; i < products.length; i++)
    for (const [item] of products[i].recipe)
      (customers[item] ??= []).push(i)
  const suppliers: Company[][] = []
  for (const target of live) {
    const uses = customers[factoryItems(target.specialty)[0]]
    if (!uses) continue
    for (const product of uses) (suppliers[product] ??= []).push(target)
  }
  return { suppliers, customers }
}

// Compare sites without capturing each lot and branch in a callback.
// Execute only the winner, after supplier stakes have competed as well.
type Investment =
  | { kind: 'stake'; target: Company; price: number }
  | { kind: 'entry'; site: Opportunity; cost: number }
  | { kind: 'share'; site: Opportunity; units: number }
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

function reinvest(
  w: World,
  f: Company,
  suppliers: Company[],
  sites: Opportunity[],
  exposure: ReturnType<typeof investmentExposure>,
) {
  const budget = companyBudget(f)
  const v = valuesOf(w.seed, f)
  const horizon = 96 + 0.48 * v.horizon
  const relatedWeight = 0.55 + 0.004 * v.diversity
  const limit = budget + companyCredit(w, f, exposure) * (1 - v.caution / 100)
  if (!(limit > 0)) return
  let best = 0
  let winner: Investment | undefined
  let bestShare = 0
  let share: Investment | undefined
  const canEnter = f.branches.length < branchLimit(f)
  for (const site of sites) {
    const { b, name, item, shop: x, plot: p } = site
    const related = name !== f.specialty
    const available = related ? budget : limit
    if (!b.plant || !allowed(w, f, b)) continue
    if (related && item === material && !(b.plant.stock[item] < b.plant.target[item])) continue
    let lot: Lot | undefined
    let free: Lot | undefined
    for (const l of p.lots) {
      if (l.owner === f.id) lot = l
      else if (!free && !l.owner && !l.operating) free = l
    }
    if (lot) {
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
      // Buy further plots of the same workshop out of cash on hand. At most
      // doubling the stake keeps growth gradual, and one plot stays cooperative.
      // A transfer of ownership adds no capacity: it waits for a year without
      // any other worthwhile investment.
      if (free) {
        const plotPrice = p.book * 0.1
        const more = wholeRights(Math.min(lot.units, free.units - 1, budget / plotPrice))
        const shareRate =
          ((0.05 * branchFacts.profit(x)) / plotPrice) *
          (0.8 + 0.004 * v.expansion) *
          (b.ownerId === f.country ? 1 : 0.8) *
          (b.bodyId === w.bases[f.home].bodyId ? 1 : 0.65) *
          (related ? relatedWeight : 1)
        if (more > 0 && shareRate > bestShare && shareRate * horizon > 1) {
          bestShare = shareRate
          share = { kind: 'share', site, units: more }
        }
      }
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
        cost =
          (branchFacts.capacity(x) ?? 0) * (0.1875 + 0.125 * (x.expansion ?? 0))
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
        (borrowed > (0.45 - 0.003 * v.caution) * cost || borrowed > equipmentCredit(w, f, r, exposure))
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
      const cost = p.book * 0.1
      const yieldRate =
        ((0.05 * branchFacts.profit(x)) / cost) *
        (0.8 + 0.004 * v.expansion) *
        (b.ownerId === f.country ? 1 : 0.8) *
        (b.bodyId === w.bases[f.home].bodyId ? 1 : 0.65) *
        (1 / (1 + 0.05 * f.branches.length)) *
        (related ? relatedWeight : 1)
      if (
        cost > 0 &&
        cost <= available &&
        yieldRate > best &&
        yieldRate * horizon > 1
      ) {
        best = yieldRate
        winner = { kind: 'entry', site, cost }
      }
    }
  }
  for (const target of suppliers) {
    if (
      target === f ||
      target.stake ||
      f.stake?.holder === target.id ||
      target.branches.some((r) => r.losses)
    )
      continue
    const price = target.capital * 0.1
    const gain = ((target.lastIncome ?? 0) * 0.1) / price
    if (
      price <= budget &&
      gain > best &&
      gain * 120 > 1 &&
      allowed(w, f, w.bases[target.home])
    ) {
      best = gain
      winner = { kind: 'stake', target, price }
    }
  }
  winner ??= share
  if (!winner) return
  if (winner.kind === 'stake') {
    subscribeCompany(w, f, winner.target, winner.price)
    return
  }
  const { site } = winner
  const { b, name, shop: x, plot: p } = site
  if (winner.kind === 'share') {
    buyPlots(w, f, b, name, winner.units)
    return
  }
  const { cost } = winner
  if (winner.kind === 'entry') {
    if (cost > budget && !drawCompany(w, f, cost - budget, exposure)) return
    buyPlots(w, f, b, name, 1)
    return
  }
  const { branch, lot, units, borrowed, service } = winner
  if (!(b.plant!.stock[material] >= units)) return
  if (borrowed && !drawEquipment(w, f, branch, borrowed, exposure)) return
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
function performanceTS(w: World, live: Company[]) {
  for (const f of live) {
    const rows = (f.samples ??= [])
    rows.push(sample(w, f))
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

export function growCompanies(w: World, live: Company[]) {
  if (engine?.world) closePerformance(engine.world, w, live, peerReason)
  else performanceTS(w, live)
  if ((w.day - START_DAY) % 360 === 0) {
    if (engine?.world) return investCompanies(engine.world, w, live)
    for (const f of live) reviewManagement(w.seed, w.day, f)
    const investors = live.filter(eligible)
    if (!investors.length) return
    const { suppliers, customers } = industryIndex(live)
    const candidates = opportunities(w, investors, customers)
    const exposure = investmentExposure()
    for (const f of investors) {
      const core = factoryItems(f.specialty)[0]
      reinvest(w, f, suppliers[core] ?? [], candidates.get(f.specialty)!, exposure)
    }
  }
}
