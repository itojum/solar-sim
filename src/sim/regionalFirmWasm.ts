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
      rows.set(
        [
          b.population,
          l.force,
          l.employed,
          l.unemployed,
          l.payroll,
          l.incomeTax,
          l.reference,
        ],
        i,
      )
      i += 7
    }
    for (const name of order) {
      const list = byName[name]
      if (!list) continue
      rows[i++] = list.length
      for (const { site, shop: x, weight } of list) {
        rows.set(
          [
            weight,
            x.profit,
            x.rate,
            x.losses,
            x.reserves,
            x.customerFunds ?? 0,
            x.merchantDue ?? 0,
            x.revenue ?? 0,
            x.cost ?? 0,
            x.capacity ?? 0,
            x.payroll ?? 0,
            x.earningsTrend ?? x.profit,
            x.openingSales ?? 0,
            x.turnoverTrend ?? x.revenue ?? 0,
            x.workers ?? 0,
            x.strike ?? 0,
            x.openings ?? 0,
            x.trainedLimit ?? x.openings ?? 0,
            x.hours ?? 0,
            x.capitalBase ?? 0,
            x.originalBase ?? 0,
            addedLines(site, x),
            x.delinquent ?? 0,
            x.arrears ?? 0,
            x.raised || 0,
            x.float || 0,
            x.advanced || 0,
            x.pit?.units ?? 0,
            x.pit?.value ?? 0,
            x.robots?.units ?? 0,
            x.robots?.value ?? 0,
            x.robots?.share ?? 0,
          ],
          i,
        )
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
    x.state = x.rate === 1 ? '稼働' : x.rate > 0 ? '減産' : '休止'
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
    x.workers = data[at + 14]
    x.strike = data[at + 15]
    x.openings = data[at + 16]
    x.trainedLimit = data[at + 17]
    x.hours = data[at + 18]
    x.capitalBase = data[at + 19]
    x.originalBase = data[at + 20]
    x.expansion = data[at + 21]
    x.delinquent = data[at + 22]
    x.arrears = data[at + 23]
    x.wage = x.workers ? x.payroll / x.workers : undefined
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
) {
  const ids = new Map(sites.map((b, i) => [b, i]))
  const first = 1 + 7 * sites.length
  let words = first
  for (const name of names)
    if (byName[name] && market.businesses?.[name])
      words += firm + branch * byName[name].length
  const data = live.ledger(125, words, (rows) => {
    rows[0] = sites.length
    let i = 1
    for (const b of sites) {
      const l = b.labor
      rows.set(
        [
          l?.payroll ?? 0,
          l?.incomeTax ?? 0,
          l?.paidWorkers ?? l?.employed ?? 0,
          b.incomeRate ?? incomeRate,
          b.subsidy ?? 0,
          0,
          0,
        ],
        i,
      )
      i += 7
    }
    for (const name of names) {
      const list = byName[name],
        x = market.businesses?.[name]
      if (!list || !x) continue
      const mode = localOnly(name) ? 2 : Number(splitPayroll(list, name))
      rows.set(
        [
          list.length,
          mode,
          x.disbursed ?? x.payroll ?? 0,
          x.payroll ?? 0,
          x.reserves,
          x.arrears ?? 0,
          x.revenue ?? 0,
          x.cost ?? 0,
          x.capacity ?? 0,
          x.earningsTrend ?? x.profit,
          x.turnoverTrend ?? 0,
          x.raised ?? 0,
          x.subsidy ?? 0,
        ],
        i,
      )
      i += firm
      for (const { site, shop, weight } of list) {
        const revenue =
          !mode && name === '造船所' ? site.yardActivity?.sales : shop.revenue
        rows.set(
          [
            weight,
            shop.reserves,
            shop.payroll ?? 0,
            shop.arrears ?? 0,
            revenue ?? 0,
            shop.workers ?? 0,
            ids.get(site)!,
          ],
          i,
        )
        i += branch
      }
    }
  })
  let i = 1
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
      shop.state = x.state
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
