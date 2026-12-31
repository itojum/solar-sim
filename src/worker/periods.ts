import * as jobFields from '../sim/workplaceColumns'
import * as branchFacts from '../sim/branchFacts'
import { productivityClosing } from '../sim/industryProductivity'
import { housingOutput } from '../sim/housing'
import { inputs } from '../sim/clientServices'
import { serviceOutput } from '../sim/services'
import type { World } from '../sim/types'
import type { Accounts, Plant } from '../sim/accounts'
import { resources } from '../sim/core'
import { onSurface, regionKey } from '../sim/baseIndex'
import { marketFields } from '../sim/regionalStats'
import { products } from '../sim/products'

const book = [
  'gdp',
  'gross',
  'intermediate',
  'real',
  'exports',
  'imports',
  'customs',
  'profit',
  'residents',
  'household',
  // Append only: saved closings are read by position.
  'tradeOutput',
  'tradeInputs',
  'services',
  'knowledge',
] as const
const flows = [
  'income',
  'corporate',
  'consumption',
  'customs',
  'revenue',
  'defense',
  'research',
  'infrastructure',
  'settlement',
  'social',
  'subsidy',
  'interest',
  'spending',
  'balance',
  'taxablePayroll',
] as const
const transfers = [
  'yardSales',
  'tributeIncome',
  'grantIncome',
  'investmentIncome',
  'tribute',
  'grants',
  'foreignInvestment',
  'externalWorks',
  'premiums',
  'payouts',
  'relief',
  'reparationsPaid',
  'reparationsReceived',
] as const
const cohort = [
  'wages',
  'support',
  'dividends',
  'benefits',
  'spent',
  'population',
  'standard',
] as const
const amenities = ['care', 'goods', 'leisure'] as const
const social = [
  'poverty',
  'inequality',
  'duration',
  'income',
  'realized',
] as const
const academy = ['spent', 'allowance'] as const
const local = [
  'serviceSales',
  'subsidy',
  'dividends',
  'externalInvestment',
] as const
const workshop = [
  'subsidy',
  'reinvested',
  'soldCost',
  'stockChange',
  'revenue',
  'cost',
  'profit',
  'tax',
  'payroll',
  'disbursed',
  'wage',
] as const
const staff = [
  'force',
  'employed',
  'unemployed',
  'paidWorkers',
  'contractedWorkers',
  'payroll',
  'incomeTax',
  'reference',
] as const
const output = [
  'made',
  'inputs',
  'used',
  'price',
  'freight',
  'unitCost',
  'productionCost',
  'productionFreight',
  'embeddedFreight',
  'stockFreight',
  'periodGross',
  'periodInputs',
] as const
// Keep a bounded history of flows. Balances, capacity, contracts and operating
// states are point-in-time information and must never be averaged.
export type Closing = Record<string, number[]>
export type PeriodReport = { count: number; mean: Closing }
function pick<T extends object>(x: T, keys: readonly (keyof T)[]) {
  return keys.map((k) => Number(x[k] ?? 0))
}
function patch<T extends object>(
  x: T,
  keys: readonly (keyof T)[],
  v?: number[],
): T {
  if (!v) return x
  const copy = { ...x }
  keys.forEach((k, i) => {
    if (v[i] !== undefined && x[k] != null) copy[k] = v[i] as T[keyof T]
  })
  return copy
}
// Include ownership in the row key so an annexation starts a fresh window.
function groundKey(b: World['bases'][string]) {
  return 'ground:' + regionKey(b.ownerId, b.bodyId) + ':' + b.id
}
const inactive = Array<number>(products.length * marketFields.length).fill(0)
export function captureClosing(w: World) {
  const rows: Closing = {}
  const productivity = productivityClosing(w)
  if (productivity) rows.productivity = productivity
  function capture(id: string, a?: Accounts) {
    if (!a) return
    rows['a' + id] = pick(a, book)
    if (a.cpi) rows['c' + id] = [a.cpi]
    rows['i' + id] = a.incoming.slice()
    rows['o' + id] = a.outgoing.slice()
  }
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto) continue
    capture(id, f.accounts)
    if (f.budget) {
      const row = pick(f.budget, flows)
      if (f.budget.taxablePayroll == null) row.pop()
      rows['f' + id] = row
      if (f.budget.tributeIncome != null)
        rows['transfers' + id] = pick(f.budget, transfers)
    }
  }
  for (const id in w.bodyAccounts) capture(id, w.bodyAccounts[id])
  for (const id in w.markets) {
    const m = w.markets[id]
    for (const k of ['prices', 'unitCost', 'freight'] as const)
      if (m[k]) rows[k + id] = pick(m[k], resources)
  }
  for (const id in w.bases) {
    const b = w.bases[id],
      p = b.plant
    if (b.status === 'abandoned') continue
    capture(id, b.accounts)
    if (w.ground && onSurface(b)) {
      const flow = w.ground.flows[id]
      // A quiet closing contributes zero, not a gap in the average.
      rows[groundKey(b)] = flow
        ? marketFields.flatMap((k) => flow[k])
        : inactive
    }
    // Append flows to preserve earlier positional saves. Older rows used
    // customer spending, with no adjustment for the remote provider.
    const localFlows = pick(b, local)
    localFlows.push(
      serviceOutput(b) - (b.serviceSales ?? 0),
      b.businessOffice?.sales ?? 0,
      (b.businessOffice?.purchases ?? 0) + inputs(b),
      b.infrastructure?.publicCost ?? 0,
      b.infrastructure?.privateCost ?? 0,
      housingOutput(b),
    )
    rows['local' + id] = localFlows
    if (b.academy) rows['academy' + id] = pick(b.academy, academy)
    if (b.households) {
      rows['hh' + id] = pick(b.households, social)
      if (b.households.amenities)
        rows['amenities' + id] = pick(b.households.amenities, amenities)
      if (b.households.serviceCoverage != null)
        rows['serviceCoverage' + id] = [b.households.serviceCoverage]
      b.households.groups.forEach(
        (g, i) => (rows['hh' + id + ':' + i] = pick(g, cohort)),
      )
    }
    if (b.insurance)
      rows['insurance:' + id] = [b.insurance.premiums, b.insurance.payouts]
    if (b.labor) {
      const row = pick(b.labor, staff)
      row.push(jobFields.workers(b.businesses?.農場) ?? 0)
      rows['l' + id] = row
    }
    for (const name in b.businesses) {
      const x = b.businesses[name]
      if (jobFields.state(x) !== '閉鎖')
        rows[id + ':' + name] = workshop.map((k) =>
          Number(
            (k === 'profit' || k === 'revenue' || k === 'cost'
              ? branchFacts[k](x)
              : k === 'payroll' || k === 'disbursed' || k === 'wage'
                ? jobFields[k](x)
                : x[k]) ?? 0,
          ),
        )
    }
    if (!p) continue
    for (const k of output) {
      const values = p[k]
      if (values)
        rows[id + k] = Array.isArray(values) ? values.slice() : Array.from(values)
    }
    rows[id + 'periodGross'] = Array.from(p.made, (n, i) => n * p.price[i])
    rows[id + 'periodInputs'] = rows[id + 'inputs'].map((n, i) => n * p.price[i])
  }
  return rows
}
export function summarize(closes: Closing[]): PeriodReport {
  const mean: Closing = {}
  const last = closes.at(-1) ?? {}
  for (const key in last) {
    const sums = last[key].slice()
    let n = 1
    for (let i = closes.length - 2; i >= 0; i--) {
      const row = closes[i][key]
      // Before transfers existed, a recorded budget had zero bilateral flows.
      if (
        !row &&
        key.startsWith('transfers') &&
        closes[i]['f' + key.slice('transfers'.length)]
      ) {
        n++
        continue
      }
      if (!row) break
      // Older saves lack sector detail or the payroll denominator. Never mix a partial
      // payroll window with a full period of tax receipts.
      if (
        (key.startsWith('lb') ||
          key[0] === 'a' ||
          (key[0] === 'f' && !key.includes(':'))) &&
        row.length < sums.length
      )
        sums.length = row.length
      n++
      for (let j = 0; j < sums.length; j++) sums[j] += row[j] ?? 0
    }
    for (let j = 0; j < sums.length; j++) sums[j] /= n
    mean[key] = sums
    // Legacy windows may contain fewer matched observations. Keep the
    // latest snapshot too, as a schedule may change before the next close.
    if (key === 'productivity') {
      mean['productivity:count'] = [n]
      mean['productivity:last'] = last[key]
    }
  }
  return { count: closes.length, mean }
}
export function averagedWorld(w: World, { mean: r }: PeriodReport): World {
  function ledger(id: string, a: Accounts): Accounts {
    return {
      ...patch(a, book, r['a' + id]),
      ...(r['a' + id]?.length < book.length
        ? {
            services: undefined,
            knowledge: undefined,
          }
        : {}),
      cpi: r['c' + id]?.[0] ?? a.cpi,
      incoming: r['i' + id] ?? a.incoming,
      outgoing: r['o' + id] ?? a.outgoing,
    }
  }
  const factions = { ...w.factions },
    bases = { ...w.bases },
    markets = { ...w.markets },
    bodyAccounts = { ...w.bodyAccounts }
  for (const id in factions) {
    const f = factions[id]
    factions[id] = {
      ...f,
      accounts: f.accounts && ledger(id, f.accounts),
      budget: f.budget && {
        ...patch(
          patch(f.budget, flows, r['f' + id]),
          transfers,
          r['transfers' + id],
        ),
        taxablePayroll: r['f' + id]?.[flows.length - 1],
      },
    }
  }
  for (const id in bodyAccounts) bodyAccounts[id] = ledger(id, bodyAccounts[id])
  for (const id in markets) {
    const m = (markets[id] = { ...markets[id] })
    for (const k of ['prices', 'unitCost', 'freight'] as const)
      if (m[k]) m[k] = patch(m[k], resources, r[k + id])
  }
  const ground = w.ground && { ...w.ground, flows: { ...w.ground.flows } }
  for (const id in bases) {
    const b = (bases[id] = patch({ ...bases[id] }, local, r['local' + id]))
    if (b.accounts) b.accounts = ledger(id, b.accounts)
    const row = ground && r[groundKey(b)]
    if (ground && row) {
      const flow = (ground.flows[id] = { ...ground.flows[id] })
      const n = products.length
      marketFields.forEach((k, i) => {
        flow[k] = row.slice(i * n, (i + 1) * n)
      })
    }
    if (b.academy) b.academy = patch(b.academy, academy, r['academy' + id])
    if (b.plant) {
      const p: Plant = { ...b.plant }
      for (const k of output) if (r[id + k]) p[k] = r[id + k]
      const flows = r['local' + id]
      if (flows) {
        const [
          net = 0,
          officeSales = 0,
          officePurchases = 0,
          publicCost = 0,
          privateCost = 0,
          housing = 0,
        ] = flows.slice(local.length)
        p.periodServices = {
          household: flows[0] + net,
          officeSales,
          officePurchases,
          publicCost,
          privateCost,
          housing,
        }
      }
      b.plant = p
    }
    if (b.households) {
      b.households = {
        ...patch(b.households, social, r['hh' + id]),
        amenities:
          b.households.amenities &&
          patch(b.households.amenities, amenities, r['amenities' + id]),
        serviceCoverage:
          r['serviceCoverage' + id]?.[0] ?? b.households.serviceCoverage,
        groups: b.households.groups.map((g, i) =>
          patch(g, cohort, r['hh' + id + ':' + i]),
        ),
      }
    }
    const insurance = r['insurance:' + id]
    if (b.insurance && insurance)
      b.insurance = {
        ...b.insurance,
        premiums: insurance[0],
        payouts: insurance[1],
      }
    if (b.labor) {
      const l = { ...patch(b.labor, staff, r['l' + id]) }
      if (r['l' + id]) l.periodFarmWorkers = r['l' + id][staff.length] ?? null
      l.unemployment = l.force ? l.unemployed / l.force : 0
      b.labor = l
    }
    if (b.businesses) {
      const shops = (b.businesses = { ...b.businesses })
      for (const name in shops)
        if (jobFields.state(shops[name]) !== '閉鎖')
          shops[name] = patch(shops[name], workshop, r[id + ':' + name])
    }
  }
  return { ...w, factions, bases, markets, bodyAccounts, ground }
}
