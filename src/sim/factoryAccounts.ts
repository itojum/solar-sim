import { investmentQuote, scheduleHearing } from './business'
import { postCash } from './businessWasm'
import { payrollBase } from './costing'
import { firstFactory, firstPlant, type factoryLayout } from './factories'
import type { Branch, Branches } from './firmBranches'
import { reasons } from './goodsPayWasm'
import { splitPayroll } from './goodsPayroll'
import type { Review } from './industrialPolicy'
import { installed } from './industry'
import { postInvoice } from './invoices'
import type { CargoForecast } from './monthlyCargo'
import { balanceLink, type prepareRenewal } from './monthlyRenewal'
import { numericRow } from './numericRows'
import { diggingAt } from './ore'
import { plantLines } from './pitLines'
import type { District } from './regionalProduction'
import { robotOrder } from './robots'
import { blankSales, factoryStock, postSales } from './sales'
import { corporateRate, incomeRate } from './tax'
import type { Base, Business, World } from './types'
import { throughputAt } from './workstations'

// Mirrors Firm (including the 22-word Cash) and Branch in factoryAccounts.zig.
// Links are offsets within this district, not addresses in Wasm memory.
export const firmWords = 70
export const branchWords = 36
export const claimWords = 12
export const manifestWords = 11
export const cash = 37
type Sales = ReturnType<typeof blankSales>
export function accountWords(
  factories: number,
  branches: number,
  shipments = branches,
) {
  return (
    factories * firmWords + branches * branchWords + shipments * manifestWords
  )
}

export function basis(site: Base, name: string) {
  return payrollBase(name) * throughputAt(site, name) * installed(site)
}

export function hasShipment(site: Base, i: number) {
  const s = site.enterpriseStock
  return !!(s?.loaded?.[i] || s?.landed?.[i])
}

export function packStock(data: Float64Array, cursor: number, site: Base, shop: Business, i: number) {
  const ledger = site.enterpriseStock
  const purchase = ledger?.purchases?.[i]
  data[cursor + 9] = ledger?.quantity[i] ?? 0
  data[cursor + 10] = ledger?.value[i] ?? 0
  data[cursor + 11] = ledger?.shipped[i] ?? 0
  data[cursor + 12] = ledger?.transitValue?.[i] ?? 0
  data[cursor + 13] = purchase?.revenue ?? 0
  data[cursor + 14] = purchase?.cost ?? 0
  data[cursor + 15] = shop.recentOutput ?? 0
}

export function packShipment(data: Float64Array, end: number, j: number, site: Base, i: number) {
  const ledger = site.enterpriseStock!
  data[end] = j
  data[end + 1] = ledger.loaded?.[i] ?? 0
  data[end + 2] = ledger.landed?.[i] ?? 0
  data[end + 3] = ledger.paid?.[i] ?? 0
  data[end + 4] = ledger.aboard?.[i] ?? 0
  data[end + 5] = ledger.transit?.[i] ?? 0
}

// Common validated sale for all single-product lines, including metered
// basic goods. The first four columns and the seven sales totals have the
// same offsets in both the basic and industrial closing rows.
export function sellProjected(
  data: Float64Array,
  at: number,
  b: Base,
  sites: Base[] | undefined,
  name: string,
  i: number,
  group: Branch[] | undefined,
  x: Business,
  reuse?: Sales,
) {
  const count = group?.length ?? 1
  const first = data[at + 1]
  for (let j = 0, row = first; j < count; j++, row += branchWords) {
    const site = group?.[j].site ?? b
    const shop = group?.[j].shop ?? x
    const s = site.enterpriseStock
    const purchase = s?.purchases?.[i]
    const local = site.plant!
    const manifest = data[row + 5]
    if (manifest) {
      if (
        !s ||
        data[manifest + 1] !== (s.loaded?.[i] ?? 0) ||
        data[manifest + 2] !== (s.landed?.[i] ?? 0) ||
        data[manifest + 3] !== (s.paid?.[i] ?? 0) ||
        data[manifest + 4] !== (s.aboard?.[i] ?? 0) ||
        data[manifest + 5] !== (s.transit?.[i] ?? 0)
      )
        return
    } else if (hasShipment(site, i)) return
    if (
      shop.state === '閉鎖' ||
      (site.plots?.[name]?.lots.length ?? 0) > 1 ||
      (data[row] >= 0 && sites?.[data[row]] !== site) ||
      data[row + 1] !== (shop.payroll ?? 0) ||
      data[row + 9] !== (s?.quantity[i] ?? 0) ||
      data[row + 10] !== (s?.value[i] ?? 0) ||
      data[row + 11] !== (s?.shipped[i] ?? 0) ||
      data[row + 12] !== (s?.transitValue?.[i] ?? 0) ||
      data[row + 13] !== (purchase?.revenue ?? 0) ||
      data[row + 14] !== (purchase?.cost ?? 0) ||
      data[row + 15] !== (shop.recentOutput ?? 0) ||
      data[row + 16] !== (local.unpaid?.[i] ?? 0) ||
      data[row + 17] !== local.made[i] ||
      data[row + 18] !== local.used[i] ||
      data[row + 19] !== local.stock[i] ||
      data[row + 20] !== (local.spoiled?.[i] ?? 0) ||
      data[row + 21] !== (local.productionCost?.[i] ?? local.price[i]) ||
      data[row + 22] !== (local.salePrice?.[i] || local.price[i])
    )
      return
    if (
      shop.payroll &&
      local.made[i] &&
      (data[row + 2] !== basis(site, name) ||
        data[row + 3] !== shop.rate ||
        data[row + 4] !== plantLines(site, shop) ||
        (i < firstFactory && data[row + 8] !== diggingAt(site, i)))
    )
      return
  }
  const total = reuse ?? blankSales()
  total.receipts = undefined
  total.cost = data[at + 19]
  total.collected = data[at + 20]
  total.revenue = data[at + 21]
  total.inventory = data[at + 22]
  total.soldCost = data[at + 23]
  total.stockChange = data[at + 24]
  total.transit = data[at + 25]
  for (let j = 0, row = first; j < count; j++, row += branchWords) {
    const site = group?.[j].site ?? b
    const shop = group?.[j].shop ?? x
    const ledger = factoryStock(site)
    ledger.quantity[i] = data[row + 23]
    ledger.value[i] = data[row + 24]
    ledger.shipped[i] = data[row + 25]
    if (ledger.purchases?.[i]) delete ledger.purchases[i]
    let received = data[row + 13]
    let transit = data[row + 12]
    const manifest = data[row + 5]
    if (manifest) {
      if (data[manifest + 1]) ledger.loaded![i] = 0
      if (data[manifest + 2]) {
        ledger.landed![i] = 0
        ledger.paid![i] = data[manifest + 6]
      }
      const aboard = (ledger.aboard ??= numericRow(40))
      const owned = (ledger.transit ??= numericRow(40))
      const value = (ledger.transitValue ??= numericRow(40))
      aboard[i] = data[manifest + 7]
      owned[i] = data[manifest + 8]
      transit = value[i] = data[manifest + 9]
      received = data[manifest + 10]
    }
    if (received > 0) (total.receipts ??= new Map()).set(site, received)
    const local = site.plant!
    if (data[row + 31] >= 0)
      local.ownSales = (local.ownSales ?? 0) + data[row + 31]
    if (data[row + 17] >= 2 ** -1022) shop.recentOutput = data[row + 32]
    if (group)
      postSales(
        shop,
        data[row + 26],
        data[row + 27],
        data[row + 28],
        data[row + 29],
        transit,
      )
  }
  return total
}

export function prepareAccounts(
  b: Base,
  district: District | undefined,
  layout: ReturnType<typeof factoryLayout>,
  register: Branches | undefined,
  renewal: ReturnType<typeof prepareRenewal>,
  data: Float64Array,
  start: number,
  header: number,
  width: number,
) {
  const n = layout.items.length
  // Only the branch claims need another output section. Branch inputs
  // and the joint account are shared by production, review and posting.
  const offsets = district && register ? new Int32Array(40) : undefined
  let claims = 0
  const households = +!!b.households?.groups.length
  let cursor = start + n * firmWords
  const scale =
    b.blockade ||
    b.damage > 0.1 ||
    (b.maintenancePaid ?? 1) < 1 ||
    b.status === 'declining' ||
    b.status === 'evacuating'
      ? 0
      : installed(b)
  const p = b.plant!
  for (let k = 0, at = start; k < n; k++, at += firmWords) {
    const i = layout.items[k]
    const name = layout.names[k]
    const x = b.businesses?.[name]
    data[at] = i
    data[at + 1] = cursor
    data[at + 2] = data[at + 3] = data[at + 63] = 0
    if (i < firstPlant) continue
    const group = register?.[name]
    if (!x || x.state === '閉鎖') {
      if (group) {
        let scale = 0
        for (const branch of group) scale += installed(branch.site)
        data[header + k * width] = scale
      }
      continue
    }
    const count = group?.length ?? 1
    let end = cursor + count * branchWords
    let j = 0,
      capacity = 0
    for (; j < count; j++, cursor += branchWords) {
      const site = group?.[j].site ?? b
      const shop = group?.[j].shop ?? x
      if (shop.state === '閉鎖' || (site.plots?.[name]?.lots.length ?? 0) > 1)
        break
      const size = installed(site)
      capacity += size
      data[cursor] =
        group && district
          ? district.sites.length === count
            ? j
            : district.sites.indexOf(site)
          : -1
      data[cursor + 1] = shop.payroll ?? 0
      data[cursor + 2] = shop.payroll
        ? payrollBase(name) * throughputAt(site, name) * size
        : 0
      data[cursor + 3] = shop.rate
      const expansion = renewal.expansion(shop)
      if (expansion < 0) data[cursor + 4] = plantLines(site, shop)
      data[cursor + 5] = expansion
      if (expansion < 0) data[cursor + 6] = shop.reserves
      data[cursor + 7] = balanceLink(expansion)
      data[cursor + 8] = i < firstFactory ? diggingAt(site, i) : 1
      packStock(data, cursor, site, shop, i)
      if (group) {
        data[cursor + 33] = size
        data[cursor + 34] = shop.arrears ?? 0
        data[cursor + 35] = group[j].weight
      } else data[cursor + 16] = site.plant!.unpaid?.[i] ?? 0
      // Sparse manifest rows follow all branches of their own firm. Each
      // input remains readable for validation even after landing the cargo.
      if (hasShipment(site, i)) {
        data[at + 3]++
        packShipment(data, end, j, site, i)
        end += manifestWords
      }
    }
    cursor = end
    if (group) {
      // Charge all sites even when one has multiple operating owners and
      // needs a local close. The normal path reads each site's size once.
      for (let t = j; t < count; t++) capacity += installed(group[t].site)
      data[header + k * width] = capacity
    }
    if (j !== count) continue
    if (group && offsets) {
      offsets[i] = at
      data[at + 62] = x.raised ?? 0
      data[at + 63] = 1 + claims * claimWords
      claims += count
    }
    data[at + 2] = count
    data[at + 5] = +!!x.newHire
    data[at + 6] = +(i >= firstFactory && i !== 17 && i !== 33 && !b.unmanned)
    data[at + 7] = x.wageClaim ? 0 : scale
    data[at + 8] = p.inquiries?.[i] ? (p.netback?.[i] ?? 0) : 0
    data[at + 9] = x.losses
    data[at + 10] = +(x.state === '休止')
    data[at + 11] = x.rate
    data[at + 12] = x.arrears ?? 0
    data[at + 13] = x.delinquent ?? 0
    data[at + 14] = x.earningsTrend ?? NaN
    data[at + 15] = x.turnoverTrend ?? NaN
    // The remaining Cash fields are outputs or are already present at
    // the front of this same Firm. Never copy last month's results.
    const c = at + cash
    data[c] = x.payroll ?? 0
    data[c + 8] = x.customerFunds ?? 0
    data[c + 9] = x.merchantDue ?? 0
    data[c + 10] = x.advanced ?? 0
    data[c + 11] = x.float ?? 0
    data[c + 12] = x.workers ?? 0
    data[c + 13] = households
    data[c + 14] = corporateRate
    data[c + 20] = x.disbursed ?? 0
    const orders = c + 22
    data[orders] = x.wageClaim ? 0 : robotOrder(b, name, x)
    data[orders + 1] = x.hours || 40
    data[orders + 2] = x.wage ?? 0
  }

  // Only commit a sale after validating every branch. Repairs, cargo or
  // construction can alter physical balances between production and review.
  function sell(
    k: number,
    name: string,
    i: number,
    group: Branch[] | undefined,
    x: Business | undefined,
    reuse?: Sales,
  ) {
    const at = start + k * firmWords
    const count = group?.length ?? 1
    if (
      !x ||
      k >= n ||
      layout.names[k] !== name ||
      data[at] !== i ||
      !data[at + 3] ||
      count !== data[at + 2]
    )
      return
    return sellProjected(data, at, b, district?.sites, name, i, group, x, reuse)
  }

  function profit(
    k: number,
    i: number,
    x: Business | undefined,
    goods: number | undefined,
    overhead: number,
    sales: Sales,
    branches: Branch[] | undefined,
    name: string,
    pending: boolean,
  ) {
    const at = start + k * firmWords
    if (
      !x ||
      x.state === '閉鎖' ||
      k >= n ||
      layout.names[k] !== name ||
      data[at] !== i ||
      data[at + 3] !== 2 ||
      (!pending && data[at + 6]) ||
      data[at + 17] !== (goods ?? 0) ||
      data[at + 18] !== overhead ||
      data[at + 19] !== sales.cost ||
      data[at + 21] !== sales.revenue ||
      data[at + 24] !== sales.stockChange ||
      data[at + cash] !== (x.payroll ?? 0)
    )
      return
    postInvoice(b, data[at + 26], data[at + 27], branches, name)
    return data[at + 28]
  }

  function settle(w: World, k: number, r: Review) {
    const at = start + k * firmWords
    const c = at + cash
    const x = r.business
    // Loans, grants, takeovers, robot orders or new ownership may change
    // entitlements after the batch. Check the live account before payment.
    if (
      k >= n ||
      r.name !== layout.names[k] ||
      data[at + 3] !== 2 ||
      data[at + 9] !== x.losses ||
      !!data[at + 10] !== (x.state === '休止') ||
      data[at + 11] !== x.rate ||
      data[at + 12] !== (x.arrears ?? 0) ||
      data[at + 13] !== (x.delinquent ?? 0) ||
      !Object.is(data[at + 14], x.earningsTrend ?? NaN) ||
      !Object.is(data[at + 15], x.turnoverTrend ?? NaN) ||
      data[at + 65] !== x.reserves ||
      data[at + 20] !== r.sales.collected ||
      data[at + 21] !== x.revenue ||
      data[at + 24] !== x.stockChange ||
      data[at + 28] !== r.profit ||
      data[at + 28] !== x.profit ||
      data[at + 29] !== x.cost ||
      data[at + 30] !== x.capacity ||
      data[at + 64] !== r.unit ||
      !!data[at + 34] !== r.critical ||
      !!data[at + 35] !== r.wanted ||
      (data[at + 10] && !!data[at + 36] !== r.opportunity) ||
      data[c] !== (x.payroll ?? 0) ||
      data[c + 5] !== (x.subsidy ?? 0) ||
      data[c + 8] !== (x.customerFunds ?? 0) ||
      data[c + 9] !== (x.merchantDue ?? 0) ||
      data[c + 10] !== (x.advanced ?? 0) ||
      data[c + 11] !== (x.float ?? 0) ||
      data[c + 12] !== (x.workers ?? 0) ||
      !!data[c + 13] !== !!b.households?.groups.length ||
      (r.branches
        ? (r.regional?.split ?? splitPayroll(r.branches, r.name))
        : (b.plots?.[r.name]?.lots.length ?? 0) > 1) ||
      (x.profit > 0 &&
        !x.subsidy &&
        !x.arrears &&
        data[c + 17] !== investmentQuote(w, b, r.name, x))
    )
      return false

    if (!r.branches) {
      const plot = b.plots?.[r.name]
      if (plot && plot.item >= 0 && plot.lots.length === 1)
        plot.lots[0].employer = undefined
      x.disbursed = x.payroll ?? 0
    }
    postCash(data, c, b, x)
    const l = b.labor
    const adjustment = data[at + 4]
    if (adjustment && l) {
      l.payroll = Math.max(0, l.payroll + adjustment)
      l.incomeTax = l.payroll * (b.incomeRate ?? incomeRate)
      if (!x.disbursed)
        l.paidWorkers = Math.max(
          0,
          (l.paidWorkers ?? l.employed) - (x.workers ?? 0),
        )
    }
    x.losses = data[at + 31]
    x.rate = data[at + 32]
    const reason = data[at + 33]
    if (reason) x.reason = reasons[reason]
    if (reason === 10) scheduleHearing(w, b, r.name)
    else x.state = x.rate === 0 ? '休止' : x.rate < 1 ? '減産' : '稼働'
    return true
  }
  return { sell, profit, settle, offsets, data, start, claims, cargo: undefined as CargoForecast | undefined }
}
