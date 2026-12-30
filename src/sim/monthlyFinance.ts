import { engine } from '../wasm/engine'
import { baseIndex } from './baseIndex'
import { prepareDebt } from './bonds'
import { sitePositions } from './monthlyEnvironment'
import { preparePensions } from './monthlyPensions'
import type { Base, Faction, World } from './types'

type Monthly = NonNullable<typeof engine>['production']
const header = 15
const site = 17
type Issuer = {
  homes: Base[]
  issue: ReturnType<typeof prepareDebt>
  at: number
  start: number
  investors: number
}

// Wages are only known after all regions have recruited. The stock of
// bonds, by contrast, is already fixed by the previous auction. Quote its
// coupons in the same per-issuer and per-lot order as the live ledger.
export function prepareFinance(w: World) {
  const { byOwner, all } = baseIndex(w)
  const positions = sitePositions(all)
  const day = w.day
  const issuers = new Map<Faction, Issuer>()
  // Columns 3.. hold the workforce after care, in the same site order
  // as the environmental survey. The national blocks keep issuer order.
  const startOfCountries = 3 + 2 * all.length
  let words = startOfCountries
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto) continue
    const homes = byOwner.get(id)?.filter((b) => b.status !== 'abandoned') ?? []
    // No new subscriptions here. They are entered with real post-trade
    // balances during openAuction, after every outstanding claim.
    const issue = prepareDebt(w, f)
    issuers.set(f, { homes, issue, at: words, start: 0, investors: 0 })
    words += header
  }
  for (const r of issuers.values()) {
    r.start = words
    words += site * r.homes.length
    r.investors = words
    if (r.issue) words += 5 * r.issue.count + r.issue.words
  }
  const pensions = preparePensions(w)
  const claims = words
  words += pensions?.words ?? 0
  let data: Float64Array
  let source: Monthly
  let run = -1
  let consumed = false

  function country(f: Faction, homes: Base[]) {
    const row = issuers.get(f)
    if (!row) return
    const { at, start, issue } = row
    const debt = issue?.read(data[at + 3], data[at + 4])
    // These checks are independent. A subsidy or merchant loss changing
    // take-home pay need not invalidate the nation's entire support table.
    let benefits = true, wages = true, premiums = true, payouts = true, strain = true
    if (row.homes.length !== homes.length) return { debt }
    for (let j = 0, k = start; j < homes.length; j++, k += site) {
      const b = homes[j], l = b.unmanned ? undefined : b.labor
      if (row.homes[j] !== b || data[k] !== (b.unmanned ? 0 : b.population) ||
          data[k + 1] !== +!!l) return { debt }
      if (!l) continue
      if (data[k + 2] !== l.unemployed || data[k + 3] !== l.force ||
          data[k + 4] !== l.reference) benefits = false
      if (data[k + 9] !== l.incomeTax || data[k + 10] !== l.payroll) wages = false
      if (data[k + 11] !== (b.insurance?.premiums ?? 0)) premiums = false
      if (data[k + 6] !== (b.insurance?.payouts ?? 0)) payouts = false
      if (data[k + 7] !== (b.demography?.elder ?? 0.12) || data[k + 8] !== b.unrest)
        strain = false
    }
    return {
      debt,
      premiums: premiums ? data[at + 5] : undefined,
      payouts: payouts ? data[at + 6] : undefined,
      strain: strain ? data[at + 14] : undefined,
      wages: wages ? { income: data[at + 9], taxable: data[at + 10] } : undefined,
      support: benefits ? {
        recipients: data[at + 11],
        total: data[at + 12],
        unemployment: data[at + 13],
        weight: (j: number) => data[start + site * j + 12],
        share: (j: number) => data[start + site * j + 14],
        directed: (j: number) => data[start + site * j + 15],
      } : undefined,
    }
  }
  return {
    words,
    bind(monthly: Monthly) {
      source = monthly
      run = monthly.runs
      data = monthly.allocate(words)
      data[0] = issuers.size
      data[1] = 0
      data[2] = all.length
      data.fill(-1, 3, startOfCountries)
      for (const { homes, issue, at, investors } of issuers.values()) {
        data[at] = homes.length
        data[at + 1] = issue?.count ?? 0
        data[at + 2] = issue?.words ?? 0
        issue?.write(data, investors)
      }
      return data
    },
    seal() {
      if (pensions) pensions.write(data.subarray(claims))
      for (const { homes, start } of issuers.values()) {
        for (let j = 0, k = start; j < homes.length; j++, k += site) {
          const b = homes[j], l = b.unmanned ? undefined : b.labor
          data[k] = b.unmanned ? 0 : b.population
          data[k + 1] = +!!l
          data[k + 2] = l?.unemployed ?? 0
          data[k + 3] = l?.force ?? 0
          data[k + 4] = l?.reference ?? 0
          data[k + 5] = b.insurance?.rate ?? 0
          data[k + 6] = b.insurance?.payouts ?? 0
          data[k + 7] = b.demography?.elder ?? 0.12
          data[k + 8] = b.unrest
          data[k + 9] = l?.incomeTax ?? 0
          data[k + 10] = l?.payroll ?? 0
          data[k + 16] = positions.get(b)!
        }
      }
      data[1] = 1
    },
    // Do not retain a view across closes, a changed engine, a failed run,
    // a detached buffer or a rewind. No finance plan is saved in World.
    consume(world: World) {
      if (consumed) return
      consumed = true
      if (world === w && world.day === day && source && source === engine?.production &&
          source.runs === run + 1 && data.length === words && data[1] === 2)
        return { country, pensions: pensions?.post }
    },
  }
}
export type MonthlyFinance = ReturnType<typeof prepareFinance>
