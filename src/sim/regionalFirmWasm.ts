import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base } from './types'
import type { Branches, Register } from './firmBranches'
import { addedLines } from './pitLines'
import { layOutBusiness } from './shapes'
import { splitPayroll } from './goodsPayroll'
import { incomeRate } from './tax'

type Live = ReturnType<typeof liveWorld>
const balance = 32,
  firm = 13,
  branch = 15

export function poolFirms(
  live: Live,
  market: Base,
  sites: Base[],
  register: Register,
  includeLabor: boolean,
) {
  const { order, byName, books, estates } = register
  const staff = includeLabor ? sites.filter((b) => b.labor) : []
  const start = 9 + 7 * staff.length
  let words = start
  for (const name of order)
    if (byName[name]) words += 1 + balance * byName[name].length
  const data = live.ledger(124, words, (rows) => {
    rows[0] = staff.length
    rows[1] = market.population
    let i = 9
    for (const b of staff) {
      const l = b.labor!
      rows[i] = b.population
      rows[i + 1] = l.force
      rows[i + 2] = l.employed
      rows[i + 3] = l.unemployed
      rows[i + 4] = l.payroll
      rows[i + 5] = l.incomeTax
      rows[i + 6] = l.reference
      i += 7
    }
    for (const name of order) {
      const list = byName[name]
      if (!list) continue
      rows[i++] = list.length
      for (const { site, shop: x, weight } of list) {
        // Balance columns match the consolidated book read below.
        rows[i] = weight
        rows[i + 1] = x.profit
        rows[i + 2] = x.rate
        rows[i + 3] = x.losses
        rows[i + 4] = x.reserves
        rows[i + 5] = x.customerFunds ?? 0
        rows[i + 6] = x.merchantDue ?? 0
        rows[i + 7] = x.revenue ?? 0
        rows[i + 8] = x.cost ?? 0
        rows[i + 9] = x.capacity ?? 0
        rows[i + 10] = x.payroll ?? 0
        rows[i + 11] = x.earningsTrend ?? x.profit
        rows[i + 12] = x.openingSales ?? 0
        rows[i + 13] = x.turnoverTrend ?? x.revenue ?? 0
        // Workforce and installed capital.
        rows[i + 14] = jobFields.workers(x) ?? 0
        rows[i + 15] = x.strike ?? 0
        rows[i + 16] = jobFields.openings(x) ?? 0
        rows[i + 17] = jobFields.trainedLimit(x) ?? jobFields.openings(x) ?? 0
        rows[i + 18] = x.hours ?? 0
        rows[i + 19] = x.capitalBase ?? 0
        rows[i + 20] = x.originalBase ?? 0
        rows[i + 21] = addedLines(site, x)
        // Claims, machinery and robot holdings.
        rows[i + 22] = x.delinquent ?? 0
        rows[i + 23] = x.arrears ?? 0
        rows[i + 24] = x.raised || 0
        rows[i + 25] = x.float || 0
        rows[i + 26] = x.advanced || 0
        rows[i + 27] = x.pit?.units ?? 0
        rows[i + 28] = x.pit?.value ?? 0
        rows[i + 29] = x.robots?.units ?? 0
        rows[i + 30] = x.robots?.value ?? 0
        rows[i + 31] = x.robots?.share ?? 0
        i += balance
      }
    }
  })
  if (staff.length)
    market.labor = {
      ...staff[0].labor!,
      force: data[2],
      employed: data[3],
      unemployed: data[4],
      payroll: data[5],
      incomeTax: data[6],
      reference: data[7],
      unemployment: data[8],
    }
  let i = start
  for (const name of order) {
    const list = byName[name]
    if (!list) {
      books[name] = layOutBusiness(estates[name])
      continue
    }
    const first = list[0].shop,
      x = layOutBusiness()
    const at = ++i
    x.profit = data[at + 1]
    x.rate = data[at + 2]
    jobFields.setState(x, x.rate === 1 ? '稼働' : x.rate > 0 ? '減産' : '休止')
    x.reason = first.reason
    x.investor = first.investor
    x.losses = data[at + 3]
    x.reserves = data[at + 4]
    x.customerFunds = data[at + 5] || undefined
    x.merchantDue = data[at + 6] || undefined
    x.cost = data[at + 8]
    x.capacity = data[at + 9]
    x.payroll = data[at + 10]
    x.earningsTrend = data[at + 11]
    x.openingSales = data[at + 12] || undefined
    x.turnoverTrend = data[at + 13]
    jobFields.setWorkers(x, data[at + 14])
    x.strike = data[at + 15]
    jobFields.setOpenings(x, data[at + 16])
    jobFields.setTrainedLimit(x, data[at + 17])
    x.hours = data[at + 18]
    x.capitalBase = data[at + 19]
    x.originalBase = data[at + 20]
    x.expansion = data[at + 21]
    x.delinquent = data[at + 22]
    x.arrears = data[at + 23]
    x.wage = jobFields.workers(x) ? x.payroll / jobFields.workers(x)! : undefined
    x.newHire = first.newHire
    // Keep optional fields absent if no branch has opened that account.
    for (const part of list) {
      const local = part.shop
      part.weight = data[i]
      i += balance
      if (!local.newHire) x.newHire = undefined
      if (local.revenue !== undefined) x.revenue = data[at + 7]
      if (local.raised) x.raised = data[at + 24]
      if (local.float) x.float = data[at + 25]
      if (local.advanced) x.advanced = data[at + 26]
      if (local.pit)
        x.pit ??= { units: data[at + 27], value: data[at + 28], pooled: true }
      if (local.robots)
        x.robots ??= {
          units: data[at + 29],
          value: data[at + 30],
          share: data[at + 31],
        }
      if (local.recoveryShares)
        (x.recoveryShares ??= []).push(...local.recoveryShares)
      for (const id in local.outside) {
        const held = (x.outside ??= {})
        held[id] = (held[id] ?? 0) + local.outside[id]
      }
    }
    books[name] = x
  }
}

export function postFirms(
  live: Live,
  market: Base,
  sites: Base[],
  names: string[],
  byName: Branches,
  localOnly: (name: string) => boolean,
  deposits?: number[],
) {
  const ids = new Map<Base, number>()
  const groups = deposits?.length ?? 0
  const first = 4 + 2 * groups + (9 + groups) * sites.length
  let words = first
  for (const name of names)
    if (byName[name] && market.businesses?.[name])
      words += firm + branch * byName[name].length
  const data = live.ledger(125, words, (rows) => {
    rows[0] = sites.length
    rows[1] = market.population
    rows[2] = market.dividends ?? 0
    rows[3] = groups
    let i = 4
    for (let k = 0; k < groups; k++) {
      rows[i++] = deposits![k]
      rows[i++] = market.households!.groups[k].savings
    }
    for (const b of sites) {
      ids.set(b, ids.size)
      rows[i++] = b.population
      rows[i++] = b.dividends ?? 0
    }
    for (const b of sites)
      for (let k = 0; k < groups; k++)
        rows[i++] = b.households?.groups[k]?.savings ?? 0
    for (const b of sites) {
      const l = b.labor
      rows[i] = l?.payroll ?? 0
      rows[i + 1] = l?.incomeTax ?? 0
      rows[i + 2] = l?.paidWorkers ?? l?.employed ?? 0
      rows[i + 3] = b.incomeRate ?? incomeRate
      rows[i + 4] = b.subsidy ?? 0
      rows[i + 5] = 0
      rows[i + 6] = 0
      i += 7
    }
    for (const name of names) {
      const list = byName[name],
        x = market.businesses?.[name]
      if (!list || !x) continue
      const mode = localOnly(name) ? 2 : Number(splitPayroll(list, name))
      rows[i] = list.length
      rows[i + 1] = mode
      rows[i + 2] = x.disbursed ?? x.payroll ?? 0
      rows[i + 3] = x.payroll ?? 0
      rows[i + 4] = x.reserves
      rows[i + 5] = x.arrears ?? 0
      rows[i + 6] = x.revenue ?? 0
      rows[i + 7] = x.cost ?? 0
      rows[i + 8] = x.capacity ?? 0
      rows[i + 9] = x.earningsTrend ?? x.profit
      rows[i + 10] = x.turnoverTrend ?? 0
      rows[i + 11] = x.raised ?? 0
      rows[i + 12] = x.subsidy ?? 0
      i += firm
      for (const { site, shop, weight } of list) {
        const revenue =
          !mode && name === '造船所' ? site.yardActivity?.sales : shop.revenue
        rows[i] = weight
        rows[i + 1] = shop.reserves
        rows[i + 2] = shop.payroll ?? 0
        rows[i + 3] = shop.arrears ?? 0
        rows[i + 4] = revenue ?? 0
        rows[i + 5] = jobFields.workers(shop) ?? 0
        rows[i + 6] = ids.get(site)!
        i += branch
      }
    }
  })
  let i = 4 + 2 * groups
  for (const b of sites) {
    b.dividends = data[i + 1]
    i += 2
  }
  for (const b of sites) {
    if (b.households)
      for (let k = 0; k < groups; k++)
        b.households.groups[k].savings = data[i + k]
    i += groups
  }
  for (const b of sites) {
    const l = b.labor
    if (l && data[i + 5]) {
      l.payroll = data[i]
      l.incomeTax = data[i + 1]
      if (data[i + 6]) l.paidWorkers = data[i + 2]
    }
    b.subsidy = data[i + 4]
    i += 7
  }
  for (const name of names) {
    const list = byName[name],
      x = market.businesses?.[name]
    if (!list || !x) continue
    const mode = data[i + 1]
    i += firm
    for (const { shop, site, weight } of list) {
      const at = i
      i += branch
      shop.reserves = data[at + 1]
      if (mode === 2) continue
      if (mode === 0) {
        shop.disbursed = data[at + 7]
        shop.arrears = data[at + 3]
        shop.delinquent = shop.arrears ? x.delinquent : 0
        if (name === '造船所') shop.revenue = data[at + 4]
        shop.cost = data[at + 8]
        shop.profit = data[at + 9]
      }
      shop.capacity = data[at + 10]
      shop.losses = x.losses
      shop.newHire = x.newHire
      jobFields.setState(shop, jobFields.state(x))
      shop.reason = x.reason
      shop.rate = x.rate
      shop.earningsTrend = data[at + 11]
      shop.turnoverTrend = data[at + 12]
      shop.raised = x.raised ? data[at + 13] : undefined
      if (!shop.turnaround) shop.investor = x.investor
      shop.subsidy = data[at + 14]
      for (const id in x.outside)
        (shop.outside ??= {})[id] = x.outside[id] * weight
      if (name === '造船所' && site.yardActivity) {
        site.yardActivity.sales = site.yardActivity.cost = 0
        delete site.yardActivity.recruiting
      }
    }
  }
}

export function districtBills(
  live: Live,
  market: Base,
  sites: Base[],
  local: Record<string, number>[],
  bills: Record<string, number>,
  byName: Branches | undefined,
  names: string[],
  excluded: string,
) {
  const keys = new Map<string, number>()
  let count = sites.length
  for (const book of local)
    for (const name in book) {
      if (name === excluded) continue
      if (!keys.has(name)) keys.set(name, keys.size + 1)
      count++
    }
  const firms = names.filter((name) => byName?.[name])
  for (const name of firms) count += byName![name].length
  const first = keys.size + 1
  const size = first + firms.length
  const out = live.ledger(145, 1 + size + 2 * count, (rows) => {
    rows[0] = size
    let i = 1 + size
    for (const b of sites) {
      rows[i++] = 0
      rows[i++] = b.repairs?.used ?? 0
    }
    for (const book of local)
      for (const name in book)
        if (name !== excluded) {
          rows[i++] = keys.get(name)!
          rows[i++] = book[name]
        }
    for (const [k, name] of firms.entries())
      for (const { shop } of byName![name]) {
        rows[i++] = first + k
        rows[i++] = shop.reserves
      }
  })
  market.repairs!.used = out[1]
  for (const [name, k] of keys) bills[name] = out[k + 1]
  for (const [k, name] of firms.entries())
    market.businesses![name].reserves = out[first + k + 1]
}
