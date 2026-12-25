import { START_DAY, YEAR, clamp, record, relationKey } from './core'
import { install, depreciate, buyEquipment, buildHomes } from './capital'
import type { Household as Group } from './households'
type Household = Group & { fundUnits?: Record<string, number> }
import type { Service } from './services'
import { factoryItems } from './factories'
import { close, dischargeWages } from './business'
import { marketAccess } from './tradeAccess'
import { investor, invest } from './investment'
import type { Base, World, Faction } from './types'

type Loan = {
  bridge?: boolean
  base: string
  name: string
  balance: number
  principal: number
  rate: number
  missed: number
  foreign?: string
  site?: string
  group?: number
  stake: number
  age: number
}
export type Bank = {
  deposits: number
  equity: number
  loans: number
  foreign: number
  investment: number
  writeOff: number
  returns: number
  rate: number
  stress: number
  crisis: boolean
  book: Loan[]
  cash: number
}
export const openBank = (): Bank => ({
  deposits: 0,
  equity: 0,
  loans: 0,
  foreign: 0,
  investment: 0,
  writeOff: 0,
  returns: 0,
  rate: 0.045,
  stress: 0,
  crisis: false,
  book: [],
  cash: 0,
})
const quarter = 90 / YEAR

// The national mutual fund pools term deposits and loss-bearing shares.
// Contributions are net of each household's liquid emergency buffer.
type Savers = {
  entries: { g: Household; site: string; index: number; free: number }[]
  total: number
}
function subscriptions(f: Faction, savers: Savers) {
  const bank = f.bank!
  if (!savers.entries.length) return
  const spare = Math.max(0, bank.cash - 0.25 * bank.deposits)
  const release = Math.min(spare * 0.25, bank.deposits)
  const dividend = Math.min(
    spare - release,
    Math.max(0, bank.equity - bank.deposits * 0.25),
  )
  let shares = 0
  for (const { g } of savers.entries) shares += g.fundUnits?.[f.id] ?? 0
  if (shares > 0) {
    bank.cash -= release + dividend
    bank.deposits -= release
    bank.equity -= dividend
    for (const { g } of savers.entries) {
      const units = g.fundUnits?.[f.id] ?? 0
      if (!units) continue
      g.savings += ((release + dividend) * units) / shares
      g.fundUnits![f.id] = (units / shares) * (bank.deposits + bank.equity)
    }
  }
  if (!savers.total) return
  const entry = Math.min(
    savers.total * 0.035,
    Math.max(0, 0.14 * savers.total - bank.deposits - bank.equity),
  )
  if (entry <= 0) return
  const capital = entry * (bank.crisis ? 0.5 : 0.16)
  bank.equity += capital
  bank.deposits += entry - capital
  bank.cash += entry
  for (const { g, free } of savers.entries) {
    if (free <= 0) continue
    const payment = (entry * free) / savers.total
    g.savings -= payment
    const units = (g.fundUnits ??= {})
    units[f.id] = (units[f.id] ?? 0) + payment
  }
}

function service(w: World, f: Faction) {
  const bank = f.bank!
  const opening = bank.loans
  let count = 0
  bank.loans = 0
  for (const l of bank.book) {
    const b = w.bases[l.base],
      x = b?.businesses?.[l.name]
    l.age++
    if (!x || b.status === 'abandoned' || x.state === '閉鎖') {
      bank.writeOff += l.balance
      continue
    }
    const free = x.arrears
      ? 0
      : Math.max(0, x.reserves - 0.12 * (x.capacity ?? 0))
    const interest = l.balance * l.rate * quarter
    const paid = Math.min(free, interest)
    const due = Math.min(
      l.balance,
      (l.principal / (l.bridge ? 4 : 16)) * (1 + l.missed),
    )
    const principal = Math.min(free - paid, due)
    x.reserves -= principal + paid
    l.balance -= principal
    bank.cash += principal + paid
    l.missed = principal + paid + 1e-9 < interest + due ? l.missed + 1 : 0
    if (l.missed >= 4) {
      bank.writeOff += l.balance
      l.balance = 0
      if (!l.bridge) x.expansion = Math.max(0, (x.expansion ?? 0) - 0.04)
      x.reason = l.bridge ? '運転資金の返済不能' : '返済不能で増設設備を償却'
      continue
    }
    bank.loans += l.balance
    // Overseas participation receives a finite profit share, never
    // guaranteed redemption. It is outside the domestic bank balance sheet.
    if (l.foreign && l.stake > 0) {
      const owner = successor(w, l.foreign)
      const site =
        l.site && w.bases[l.site]?.ownerId === owner.id
          ? l.site
          : owner.capitalId
      const g = w.bases[site]?.households?.groups[l.group ?? 1]
      if (
        g &&
        w.bases[site].ownerId === owner.id &&
        !x.arrears &&
        !w.wars.some(
          (r) =>
            (r.attacker === owner.id && r.defender === b.ownerId) ||
            (r.defender === owner.id && r.attacker === b.ownerId),
        ) &&
        (w.relations[relationKey(owner.id, b.ownerId)] ?? 0) >= 0
      ) {
        const amount = Math.min(
          Math.max(0, free - principal - paid),
          l.stake * 0.09,
          Math.max(0, x.profit) * 0.025,
        )
        x.reserves -= amount
        g.savings += amount
        owner.bank!.returns += amount
      }
      if (l.age >= 20) l.stake = 0
      else owner.bank!.foreign += l.stake
    }
    if (l.balance > 0 || l.stake > 0) bank.book[count++] = l
  }
  bank.book.length = count
  const assets = bank.cash + bank.loans
  // Loss waterfall: shareholder equity first, then uninsured deposits.
  bank.deposits = Math.min(bank.deposits, assets)
  bank.equity = assets - bank.deposits
  const losses = opening ? bank.writeOff / opening : 0
  const distressed =
    assets > 0 ? Math.max(0, 1 - bank.equity / (assets * 0.1)) : 0
  bank.stress = clamp(bank.stress * 0.78 + losses * 2 + distressed * 0.22, 1)
  const crisis = bank.stress > (bank.crisis ? 0.22 : 0.6)
  if (crisis !== bank.crisis && !f.mergedInto)
    record(
      w,
      crisis ? 'crisis' : 'development',
      f.name +
        (crisis
          ? 'で貸倒れが広がり銀行が融資を制限'
          : 'の銀行が信用収縮から回復'),
      [f.id],
    )
  bank.crisis = crisis
  bank.rate = clamp(
    (f.budget?.finance?.rate ?? 0.02) + 0.024 + bank.stress * 0.15,
    0.3,
    0.015,
  )
}
function successor(w: World, id: string) {
  let f = w.factions[id]
  while (f.mergedInto) f = w.factions[f.mergedInto]
  return f
}

// Working-capital credit has a shorter term than equipment finance. After a
// year of wage defaults unsecured claims face liquidation or reorganisation.
export function workout(w: World, b: Base, bank: Bank) {
  if (b.status === 'abandoned') return
  for (const name in b.businesses) {
    const x = b.businesses[name]
    if (!x.arrears) continue
    if (x.state === '閉鎖') {
      dischargeWages(b, x)
      continue
    }
    const age = x.delinquent ?? 0
    if (age < 12) {
      if (
        !age ||
        age > 3 ||
        bank.crisis ||
        b.blockade ||
        !x.revenue ||
        x.revenue < 0.72 * (x.cost ?? 0)
      )
        continue
      const cash = Math.min(
        bank.cash - 0.25 * bank.deposits,
        bank.equity * 7 - bank.loans,
      )
      const amount = Math.min(x.arrears, 0.4 * x.revenue)
      if (
        cash < amount ||
        bank.book.some((l) => l.base === b.id && l.name === name)
      )
        continue
      bank.cash -= amount
      bank.loans += amount
      x.reserves += amount
      bank.book.push({
        name,
        base: b.id,
        principal: amount,
        balance: amount,
        rate: bank.rate + 0.02,
        age: 0,
        missed: 0,
        stake: 0,
        bridge: true,
      })
      x.reason = '未払給与のため運転資金を調達'
      continue
    }
    const slot = b.factories?.indexOf(name) ?? -1
    const buyer = investor(b, Math.max(1e-6, 0.2 * x.arrears), name)
    if (buyer && !x.investor) {
      const proceeds = Math.min(
        buyer.x.reserves - 0.45 * (buyer.x.capacity ?? 0),
        x.arrears + 0.1 * (x.capacity ?? 0),
      )
      invest(buyer.x, proceeds)
      x.reserves += proceeds
      x.investor = buyer.name
    }
    if (slot >= 0 && x.reserves < x.arrears && x.losses >= 9) {
      b.factories!.splice(slot, 1)
      close(w, b, name, x)
      if (b.enterpriseStock)
        for (const i of factoryItems(name))
          b.enterpriseStock.quantity[i] = b.enterpriseStock.value[i] = 0
      x.inventory = 0
    } else {
      // Essential utilities remain in service through a change of operator.
      dischargeWages(b, x)
      x.reason = '給与債権の整理と事業再建'
      x.losses = 0
      x.rate = Math.max(0.35, x.rate)
      x.state = x.rate < 1 ? '減産' : '稼働'
    }
  }
}

function extend(
  w: World,
  b: Base,
  sources: Faction[],
  savers: Record<string, Savers>,
  funded: Set<string>,
) {
  const f = w.factions[b.ownerId],
    bank = f.bank!,
    p = b.plant
  if (
    !p ||
    !b.businesses ||
    b.unmanned ||
    b.blockade ||
    b.damage > 0.1 ||
    !b.population ||
    bank.crisis ||
    b.status === 'evacuating' ||
    b.status === 'declining' ||
    (b.maintenancePaid ?? 1) < 1
  )
    return
  const room =
    Math.min(bank.cash - 0.22 * bank.deposits, bank.equity * 7 - bank.loans) *
    (1 - bank.stress)
  if (room <= 0) return
  let target = '',
    best = 0,
    amount = 0
  for (const name in b.businesses) {
    const x = b.businesses?.[name]
    if (
      !x ||
      x.state === '閉鎖' ||
      x.state === '休止' ||
      x.rate < 0.65 ||
      x.arrears ||
      !x.capacity ||
      funded.has(name)
    )
      continue
    // An isolated bad month need not cancel a viable project.
    const expected =
      0.4 * x.profit + 0.6 * (x.earningsTrend ?? x.profit) - (x.subsidy ?? 0)
    if (expected <= 0) continue
    const growth = clamp(
      (x.revenue ?? 0) / Math.max(1e-9, x.turnoverTrend ?? x.revenue ?? 0) - 1,
      1,
    )
    const cost = x.capacity * (0.15 + 0.1 * (x.expansion ?? 0))
    if (room < cost * 0.45 || x.reserves < cost * 0.55 + 0.2 * x.capacity)
      continue

    const market = b.serviceMarket?.[name as Service]
    if (market?.orders) {
      const unmet = clamp(1 - market.served / market.orders, 1)
      const score =
        (Math.min(market.orders * market.price * unmet, 0.04 * expected) *
          YEAR) /
          30 /
          cost -
        bank.rate -
        0.06 +
        growth * 0.12 -
        b.unrest / 500
      if (score > best) {
        best = score
        target = name
        amount = cost
      }
      continue
    }
    for (const i of factoryItems(name)) {
      if (!p.made[i] || p.target[i] <= 0) continue
      const shortage = clamp(1 - p.stock[i] / p.target[i], 1)
      const margin = p.price[i] - (p.productionCost?.[i] ?? p.price[i])
      // Real foreign sales, inbound freight and forward orders reveal which
      // local lines can displace expensive imports or earn export margins.
      const scale = Math.max(1e-6, p.price[i] * p.made[i])
      const exportShare = clamp(
        ((b.accounts?.outgoing[i] ?? 0) * 30) / YEAR / scale,
        1,
      )
      const substitution = clamp(
        ((b.accounts?.incoming[i] ?? 0) * 30) / YEAR / scale,
        1,
      )
      const backlog = clamp((p.forecast?.[i] ?? 0) / p.made[i] - 1, 1)
      const utilization = clamp(
        shortage +
          0.5 * exportShare +
          0.35 * substitution +
          0.3 * growth +
          0.5 * backlog,
        1,
      )
      const score =
        (utilization * Math.min(expected, margin * p.made[i]) * 0.04 * YEAR) /
          30 /
          cost -
        bank.rate -
        0.03 -
        b.unrest / 500
      if (score > best) {
        best = score
        target = name
        amount = cost
      }
    }
  }
  if (!target) return
  if (!buyEquipment(b, amount)) return
  let sponsor: Savers['entries'][number] | undefined
  const x = b.businesses![target]
  let foreign: string | undefined,
    stake = 0,
    appeal = 0
  for (const other of sources) {
    if (other.id === f.id || other.bank!.crisis) continue
    const trust = w.relations[relationKey(other.id, f.id)] ?? 0
    if (
      trust < 20 ||
      marketAccess(w, other.id, f.id) === '全面禁輸' ||
      w.wars.some(
        (r) =>
          (r.attacker === other.id && r.defender === f.id) ||
          (r.defender === other.id && r.attacker === f.id),
      )
    )
      continue
    let richest: Savers['entries'][number] | undefined
    for (const investor of savers[other.id].entries) {
      const g = investor.g
      if (
        g.savings - 2 * g.spent >= amount * 0.2 &&
        g.savings * 0.01 >= amount * 0.2 &&
        (!richest || richest.g.savings < g.savings)
      )
        richest = investor
    }
    if (!richest) continue
    const distanceRisk =
      b.bodyId === w.bases[other.capitalId]?.bodyId ? 0 : 0.035
    const score =
      best -
      0.06 -
      (100 - trust) / 400 +
      other.values.trade / 1000 -
      distanceRisk
    if (score > appeal) {
      foreign = other.id
      sponsor = richest
      appeal = score
    }
  }
  if (foreign) {
    const parent = w.factions[foreign]
    stake = amount * 0.2
    sponsor!.g.savings -= stake
    parent.bank!.foreign += stake
  }
  const principal = amount * 0.45
  bank.cash -= principal
  bank.loans += principal
  bank.investment += amount
  bank.book.push({
    name: target,
    base: b.id,
    principal,
    balance: principal,
    rate: bank.rate,
    missed: 0,
    age: 0,
    stake,
    foreign,
    site: sponsor?.site,
    group: sponsor?.index,
  })
  funded.add(target)
  invest(x, amount - stake - principal)
  install(b, x, amount, 0.04, !!b.serviceMarket?.[target as Service])
  x.reason = foreign ? '海外出資と銀行融資で増設' : '内部留保と銀行融資で増設'
  return true
}

export function creditMonth(w: World) {
  if ((w.day - START_DAY) % 90 !== 0) return
  const countries = Object.values(w.factions)
  const active = countries.filter((f) => !f.mergedInto)
  for (const f of countries) {
    const bank = (f.bank ??= openBank())
    bank.foreign = bank.investment = bank.writeOff = bank.returns = 0
  }
  for (const f of countries) {
    if (f.mergedInto && (f.bank!.cash || f.bank!.book.length)) {
      const to = successor(w, f.id).bank!,
        from = f.bank!
      to.cash += from.cash
      to.deposits += from.deposits
      to.book.push(...from.book)
      to.loans += from.loans
      f.bank = openBank()
    }
  }
  const savers: Record<string, Savers> = {}
  for (const f of active) {
    service(w, f)
    savers[f.id] = { total: 0, entries: [] }
  }
  for (const id in w.bases) {
    const b = w.bases[id]
    depreciate(b)
    const groups = b.households?.groups
    const pool = savers[b.ownerId]
    if (!groups || !b.population || !pool) continue
    for (let index = 0; index < groups.length; index++) {
      const g = groups[index]
      const free = Math.max(
        0,
        g.savings - Math.max(g.spent * 2, g.reserveTarget ?? 0),
      )
      pool.total += free
      pool.entries.push({ g, site: id, index, free })
    }
  }
  for (const f of active) subscriptions(f, savers[f.id])
  // Index existing commitments once per quarter instead of scanning every
  // loan for every potential project in each round.
  const accounts = new Map<string, Set<string>>()
  for (const f of active)
    for (const loan of f.bank!.book) {
      let set = accounts.get(loan.base)
      if (!set) accounts.set(loan.base, (set = new Set()))
      set.add(loan.name)
    }
  // Rank regions by profitable sales and export demand. A second round
  // starts only once each solvent region has seen the domestic credit pool.
  const sites = []
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!savers[b.ownerId] || b.status === 'abandoned') continue
    workout(w, b, w.factions[b.ownerId].bank!)
    const funded = accounts.get(id) ?? new Set<string>()
    buildHomes(b, w.factions[b.ownerId])
    if (b.unmanned || !b.population || !b.plant || b.blockade) continue
    let profit = 0,
      revenue = 0
    for (const key in b.businesses) {
      const x = b.businesses[key]
      if (x.state === '閉鎖') continue
      profit += x.earningsTrend ?? x.profit
      revenue += x.turnoverTrend ?? x.revenue ?? 0
    }
    const rank =
      (profit + (0.1 * (b.accounts?.exports ?? 0) * 30) / YEAR) /
        Math.max(1, revenue) -
      b.unrest / 500 -
      b.damage
    sites.push({ b, rank, funded, done: false })
  }
  sites.sort((a, b) => b.rank - a.rank)
  for (let round = 0; round < 4; round++) {
    let any = false
    for (const site of sites) {
      if (site.done) continue
      if (extend(w, site.b, active, savers, site.funded)) any = true
      else site.done = true
    }
    if (!any) break
  }
}
