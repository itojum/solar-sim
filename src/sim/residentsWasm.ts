import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base, World } from './types'
import type { District } from './regionalProduction'
import { consumerIndex } from './cpi'
import { corporateRate, consumptionRate } from './tax'
import { services } from './services'
import { regularHours } from './living'
import { habitatLimit } from './habitat'
import { layOutBusiness } from './shapes'
import { invalidateWorkplaces } from './workplaces'
import { START_DAY } from './core'
import { refreshMarkets } from './scheduleWasm'

type Live = ReturnType<typeof liveWorld>
type Market = { market: Base; sites: Base[] }
const home = 146
function enterHome(d: Float64Array, k: number, b: Base) {
  const h = b.households!,
    p = b.plant!,
    l = b.labor,
    ins = b.insurance
  d.set(
    [
      b.population,
      p.household ?? 0,
      p.essentialPaid ?? 0,
      h.durableBought ?? 0,
      h.durableOrder ?? 0,
      p.salePrice?.[32] ?? p.price[32],
      consumerIndex(b),
      b.serviceDemand ?? 0,
      b.serviceSales ?? 0,
      l?.payroll ?? 0,
      l?.incomeTax ?? 0,
      ins?.rate ?? 0,
      ins?.premiums ?? 0,
      ins?.payouts ?? 0,
      b.dividends ?? 0,
      l?.force ?? 0,
      l?.unemployed ?? 0,
      l?.unemployment ?? 0,
      h.aid ?? 0,
      h.aspirations?.factor ?? 1,
      h.duration,
      h.hardship,
      b.basicCoverage ?? 1,
      b.capacity,
      b.works?.ringSeats ?? 0,
      b.visitors ?? 0,
      b.infrastructure?.coverage ?? 1,
      b.housing?.condition ?? 1,
      b.maintenancePaid ?? 1,
      b.unrest,
      b.damage,
      +!!b.blockade,
      b.demography?.young ?? 0.31,
      b.demography?.elder ?? 0.12,
      regularHours(b),
      p.welfare ?? b.welfare ?? 1,
    ],
    k,
  )
  k += 36
  for (const name of services) {
    const s = b.serviceMarket?.[name]
    d.set([s?.need ?? 0, s?.served ?? 0, s?.quality ?? 1], k)
    k += 3
  }
  for (let i = 30; i <= 32; i++) {
    d.set([p.used[i], p.inputs[i], p.spoiled?.[i] ?? 0, p.quality?.[i] ?? 1], k)
    k += 4
  }
  for (const g of h.groups) {
    d.set(
      [
        g.population,
        g.essential,
        g.optional,
        g.durableOrder ?? 0,
        g.serviceOrder ?? 0,
        g.savings,
        g.benefits,
        g.reserveTarget ?? 0,
        g.durables ?? 0,
        g.leisure ?? NaN,
      ],
      k,
    )
    k += 16
  }
}
function postHome(d: Float64Array, k: number, b: Base, member: boolean) {
  const h = b.households!
  b.plant!.household = d[k + 1]
  if (b.insurance) b.insurance.premiums = d[k + 12]
  if (member) {
    h.durableBought = d[k + 3]
    h.durableOrder = d[k + 4]
  }
  h.duration = d[k + 20]
  h.hardship = d[k + 21]
  h.serviceCoverage = d[k + 136]
  h.amenities = { care: d[k + 137], goods: d[k + 138], leisure: d[k + 139] }
  h.realized = d[k + 140]
  h.income = d[k + 141]
  h.poverty = d[k + 142]
  h.means = d[k + 143]
  h.support = d[k + 144]
  h.inequality = d[k + 145]
  k += 72
  for (const g of h.groups) {
    if (member) {
      g.essential = d[k + 1]
      g.optional = d[k + 2]
      g.durableOrder = d[k + 3]
      g.serviceOrder = d[k + 4]
      g.reserveTarget = d[k + 7]
      g.leisure = Number.isNaN(d[k + 9]) ? undefined : d[k + 9]
    }
    g.savings = d[k + 5]
    g.durables = d[k + 8]
    g.durableBought = d[k + 10]
    g.spent = d[k + 11]
    g.wages = d[k + 12]
    g.support = d[k + 13]
    g.dividends = d[k + 14]
    g.standard = d[k + 15]
    k += 16
  }
}
// A regional row precedes its member rows. Deposits are read from the
// members at closing, after repairs and claims against wages.
export function settleMarkets(live: Live, markets: Market[]) {
  let words = 1
  for (const { sites } of markets) words += 1 + home * (sites.length + 1)
  const data = live.ledger(150, words, (d) => {
    d[0] = 1 + consumptionRate
    let k = 1
    for (const { market, sites } of markets) {
      d[k++] = sites.length
      enterHome(d, k, market)
      k += home
      for (const b of sites) {
        enterHome(d, k, b)
        k += home
      }
    }
  })
  let k = 1
  for (const { market, sites } of markets) {
    k++
    if (sites.length) {
      market.serviceSales = data[k + 8]
      market.insurance!.payouts = data[k + 13]
      market.dividends = data[k + 14]
      market.labor = {
        ...(market.labor ?? sites[0].labor!),
        force: data[k + 15],
        unemployed: data[k + 16],
        unemployment: data[k + 17],
      }
    }
    postHome(data, k, market, false)
    k += home
    for (const b of sites) {
      postHome(data, k, b, true)
      k += home
    }
  }
}

const rentWidth = 43
function settleRent(live: Live, w: World, active: Base[]) {
  const homes: Base[] = []
  for (const b of active) {
    if (
      !b.households?.groups.length ||
      b.unmanned ||
      !b.population ||
      !b.labor ||
      b.status === 'abandoned'
    ) {
      if (b.housing) b.housing.cash = b.housing.imputed = b.housing.units = 0
    } else homes.push(b)
  }
  const data = live.ledger(151, 2 + rentWidth * homes.length, (d) => {
    d.set([+((w.day - START_DAY) % 90 === 0), corporateRate])
    let k = 2
    for (const b of homes) {
      const f = w.factions[b.ownerId],
        h = b.housing,
        x = b.businesses?.住宅管理
      d.set(
        [
          b.population,
          b.labor!.reference,
          b.labor!.payroll,
          b.capacity,
          b.works?.ringSeats ?? 0,
          habitatLimit(b, f),
          b.infrastructure?.coverage ?? 1,
          h?.condition ?? 1,
          b.visitors ?? 0,
          f.bank?.rate ?? 0.045,
          +!!h,
          h?.rent ?? 0,
          h?.price ?? 0,
          h?.expectation ?? 0,
          h?.ownership ?? 0.65,
          0,
          0,
          0,
          0,
          0,
          +!!(b.plots && b.businesses && jobFields.state(x) !== '閉鎖'),
          b.plots?.住宅管理?.active ?? 1,
          b.damage,
          b.maintenancePaid ?? 1,
          x?.reserves ?? 0,
          x?.capacity ?? -1,
          x?.profit ?? 0,
          x?.losses ?? 0,
          x?.revenue ?? 0,
          x?.cost ?? 0,
          0,
        ],
        k,
      )
      k += 31
      for (const g of b.households!.groups) {
        d.set([g.population, g.savings, g.capitalIncome ?? 0], k)
        k += 3
      }
    }
  })
  let k = 2
  for (const b of homes) {
    const h = (b.housing ??= {
      rent: 0,
      price: 0,
      expectation: 0,
      ownership: 0.65,
      vacant: 0,
      burden: 0,
      units: 0,
      cash: 0,
      imputed: 0,
      pending: 0,
      months: 0,
      condition: 1,
    })
    h.rent = data[k + 11]
    h.price = data[k + 12]
    h.expectation = data[k + 13]
    h.vacant = data[k + 15]
    h.burden = data[k + 16]
    h.units = data[k + 17]
    h.cash = data[k + 18]
    h.imputed = data[k + 19]
    if (data[k + 30]) {
      const firms = b.businesses!
      if (!firms.住宅管理) invalidateWorkplaces(firms)
      const x = (firms.住宅管理 ??= layOutBusiness({
        state: '稼働',
        rate: 1,
        profit: 0,
        reserves: 0,
        losses: 0,
        reason: '業務委託',
      }))
      if (data[k + 30] === 2) {
        x.reserves = data[k + 24]
        x.capacity = data[k + 25]
        x.profit = data[k + 26]
        x.losses = data[k + 27]
        x.revenue = data[k + 28]
        x.cost = data[k + 29]
        x.rate = 1
        jobFields.setState(x, '稼働')
        x.reason = '受託業務の入金'
      }
    }
    k += 31
    for (const g of b.households!.groups) {
      g.savings = data[k + 1]
      g.capitalIncome = data[k + 2]
      k += 3
    }
  }
}

export function closeResidents(
  live: Live,
  w: World,
  active: Base[],
  joint: Map<Base, District>,
) {
  const markets: Market[] = []
  for (const b of active) {
    const d = joint.get(b)
    if (d) {
      if (d.sites[0] === b) markets.push(d)
    } else if (b.households && b.plant && b.labor && b.population > 0)
      markets.push({ market: b, sites: [] })
  }
  settleMarkets(live, markets)
  settleRent(live, w, active)
  refreshMarkets(live, w, active)
  for (const b of active) b.welfare = b.plant!.welfare
}
