import { earthCountries } from '../data/earthCountries'
import { dailyBatch } from '../wasm/utilities'
import { engine } from '../wasm/engine'
import type { Service } from './services'
import { groundArrivals } from './ground'
import { dockHeld } from './dockParts'
import { operateFacilities } from './facilities'
import { commerce } from './commerce'
import { postCpi, setConsumerBase } from './cpi'
import { economy, refresh } from './economy'
import { closeAccounts, productionMonth } from './accounts'
import { closeBudget } from './budget'
import { openProductionMonth } from './market'
import { captureInputs } from './quality'
import { START_DAY, resources } from './core'
import type { Accounts } from './accounts'
import type { OpeningMode, World } from './types'

// IMF WEO, NGDPD / WEOWORLD, 2026, expressed here in whole US dollars.
// This fixed conversion is for presentation. Budgets and ledgers stay in Cr.
export const EARTH_GDP_2026_USD = 128_003_776_000_000

export const COUNTRIES_GDP_2026_USD = earthCountries.reduce(
  (sum, country) => sum + country.gdpMillion * 1_000_000,
  0,
)

function estimate(source: Accounts): Accounts {
  return {
    residents: 0,
    gdp: source.gdp,
    real: source.real,
    sectors: source.sectors,
    gross: source.gross,
    intermediate: source.intermediate,
    services: source.services,
    knowledge: source.knowledge,
    tradeOutput: source.tradeOutput ?? 0,
    tradeInputs: source.tradeInputs ?? 0,
    customs: 0,
    imports: 0,
    exports: 0,
    profit: 0,
    incoming: Array(source.incoming.length).fill(0),
    outgoing: Array(source.outgoing.length).fill(0),
  }
}

function openingAccounts(w: World, source: World) {
  w.basePrices = source.basePrices
  w.serviceBasePrices = source.serviceBasePrices
  w.accountsDay = START_DAY
  w.bodyAccounts = { earth: estimate(source.bodyAccounts!.earth) }
  for (const f of Object.values(w.factions)) {
    const a = source.factions[f.id]?.accounts
    if (a) f.accounts = estimate(a)
  }
  for (const b of Object.values(w.bases)) {
    const a = source.bases[b.id]?.accounts
    if (a) {
      b.accounts = estimate(a)
      b.accounts.residents = b.population
      w.factions[b.ownerId].accounts!.residents! += b.population
      w.bodyAccounts.earth.residents! += b.population
    }
  }
}

// Run a closed economic rehearsal. No orbit searches, fleet dispatch, research,
// wars or political decisions. Only city operating balances survive the rehearsal.
export function calibrateOpening(
  w: World,
  sim: World,
  coldStep?: (w: World) => void,
) {
  setConsumerBase(w)
  setConsumerBase(sim, w.cpiBase)
  if (coldStep) {
    for (let d = 0; d < 30; d++) coldStep(sim)
    w.usdPerCr = EARTH_GDP_2026_USD / sim.bodyAccounts!.earth.gdp
    openingAccounts(w, sim)
    postCpi(w)
    return
  }
  const sums: Record<string, Accounts> = {}
  const fields = [
    'gross',
    'intermediate',
    'gdp',
    'real',
    'services',
    'knowledge',
    'tradeOutput',
    'tradeInputs',
  ] as const

  const sites = Object.values(sim.bases)
  // The rehearsal estimates inherited contracts. The playable world is
  // a separate set of bases and reprices them from its first closing.
  for (const b of sites) b.openingContracts = true
  for (let period = 0; period < 24; period++) {
    for (const b of sites)
      if (b.kind === 'city') {
        operateFacilities(sim, b, sim.factions[b.ownerId])
        if (!period) refresh(b, sim.factions[b.ownerId])
      }
    const utilities = dailyBatch(engine?.world)
    for (let remaining = 30; remaining > 0;) {
      sim.day++
      groundArrivals(sim)
      if (utilities) {
        let days = remaining
        for (const load of sim.ground?.transit ?? [])
          days = Math.min(days, Math.ceil(load.arrive - sim.day))
        utilities.rehearse(sites, sim.day, days)
        remaining -= days
        sim.day += days - 1
      } else {
        for (const b of sites) {
          economy(b, sim.day)
          b.population = w.bases[b.id].population
        }
        remaining--
      }
    }
    productionMonth(sim, 1, true, openProductionMonth(sim, false))
    for (const b of sites) if (b.plant) captureInputs(b.plant)
    commerce(sim)
    closeAccounts(sim)
    // The whole rehearsal is one base year, so no links are made in it.
    sim.chain = undefined
    closeBudget(sim, false)
    if (period < 12) continue
    for (const b of sites) {
      const a = b.accounts!
      const sum = (sums[b.id] ??= {
        ...estimate(a),
        gross: 0,
        gdp: 0,
        intermediate: 0,
        real: 0,
        services: 0,
        knowledge: 0,
        tradeOutput: 0,
        tradeInputs: 0,
        sectors: Array(12).fill(0),
      })
      for (const key of fields) sum[key] = sum[key]! + (a[key] ?? 0) / 12
      if (a.sectors)
        for (let i = 0; i < 12; i++) sum.sectors![i] += a.sectors[i] / 12
    }
  }
  const total = sim.bodyAccounts!.earth
  const reset = (a: Accounts) => {
    for (const k of fields) a[k] = 0
    a.sectors = Array(12).fill(0)
  }
  reset(total)
  for (const f of Object.values(sim.factions)) reset(f.accounts!)
  for (const b of sites) {
    b.accounts = sums[b.id]
    for (const a of [total, sim.factions[b.ownerId].accounts!]) {
      for (const k of fields) a[k] = a[k]! + b.accounts[k]!
      for (let i = 0; i < 12; i++) a.sectors![i] += b.accounts.sectors![i]
    }
    const target = w.bases[b.id]
    if (b.kind !== 'city' || !b.plant || !target.plant) continue
    const p = target.plant
    for (let i = 0; i < 5; i++) {
      const r = resources[i]
      p.stock[i] = target.stock[r] = Math.min(target.reserves[r], b.stock[r])
    }
    for (let i = 5; i < 40; i++) p.stock[i] = b.plant.stock[i]
    target.dockParts = b.dockParts
    p.openingStock = Array.from(p.stock, (n, i) => n + dockHeld(b, i))
    // Keep the city's original quote and target rows. Replacing these
    // after rehearsal invalidates optimized readers of both ledgers.
    for (let i = 0; i < p.price.length; i++) {
      p.price[i] = b.plant.price[i]
      p.target[i] = b.plant.target[i]
    }
    p.forecast = b.plant.forecast
    p.unitCost = b.plant.unitCost
    p.lastBasicCost = b.plant.lastBasicCost
    p.deliveries = b.plant.deliveries
    p.stockFreight = b.plant.stockFreight
    p.freight = b.plant.freight
    p.embeddedFreight = b.plant.embeddedFreight
    target.occupations = b.occupations
    target.households = b.households
    // The preceding budget already funded these payments. They are in
    // transit until the first household close, not current tax receipts.
    target.publicPay = b.publicPay
    target.transfer = b.transfer
    target.pension = b.pension
    if (target.demography)
      target.demography.pensionSupport = b.demography?.pensionSupport
    if (b.housing)
      target.housing = { ...b.housing, cash: 0, imputed: 0, units: 0 }
    target.labor = b.labor
    if (target.labor) target.labor.payroll = target.labor.incomeTax = 0
    // Materialize the incremental opening ledger once for repeated enumeration.
    target.businesses = b.businesses && { ...b.businesses }
    target.enterpriseStock = b.enterpriseStock
    if (b.businessOffice)
      target.businessOffice = {
        ...b.businessOffice,
        remoteSales: 0,
        remotePurchases: 0,
        sales: 0,
        purchases: 0,
        imports: 0,
        exports: 0,
        inputVolume: 0,
        outputVolume: 0,
      }
    if (b.infrastructure)
      target.infrastructure = {
        ...b.infrastructure,
        settled: false,
        publicCost: 0,
        privateCost: 0,
        publicUnits: 0,
        privateUnits: 0,
        investment: 0,
      }
    target.serviceMarket = b.serviceMarket
    if (target.serviceMarket)
      for (const key of Object.keys(target.serviceMarket) as Service[]) {
        const m = target.serviceMarket[key]
        m.clients = undefined
        m.served =
          m.remoteIn =
          m.remoteOut =
          m.imports =
          m.exports =
          m.remoteIncome =
          m.remoteExpense =
            0
      }
    for (const name in target.businesses) {
      const x = target.businesses[name]
      x.clientCost = 0
      x.delinquent =
        x.arrears =
        x.profit =
        x.payroll =
        x.disbursed =
        x.hired =
        x.departures =
          0
      if (x.revenue && x.state !== '閉鎖') x.openingSales = x.revenue
      x.revenue = x.cost = x.subsidy = x.tax = 0
      x.closedDay = undefined
      // The backcast has no banks or investors. Firms still in business open
      // with the working capital a new firm would have, not with its losses.
      if (x.state !== '閉鎖' && x.capacity) {
        x.reserves = Math.max(x.reserves, x.capacity / 3)
        x.losses = 0
      }
    }
    refresh(target, w.factions[b.ownerId])
  }
  const earth = total.gdp
  if (!(earth > 0 && total.real > 0)) throw Error('初期決算の基準額が不正です')
  const adjust = earth / total.real
  for (const a of [
    total,
    ...Object.values(sums),
    ...Object.values(sim.factions).map((f) => f.accounts!),
  ]) {
    a.real *= adjust
    a.sectors = a.sectors!.map((v) => v * adjust)
  }
  // Use the same price basis for the backcast and the subsequent periods.
  sim.basePrices = sim.basePrices!.map((v) => v * adjust)
  sim.serviceBasePrices = sim.serviceBasePrices!.map((v) => v * adjust)
  w.usdPerCr =
    (w.scenario === 'countries' ? COUNTRIES_GDP_2026_USD : EARTH_GDP_2026_USD) /
    earth
  openingAccounts(w, sim)
  setConsumerBase(w)
  postCpi(w)
}
// A saved world may be centuries old or affected by player actions. Rebuild
// the opening benchmark from its original seed, never from today's production.
export function restoreCalibration(
  w: World,
  create: (seed: number, mode?: OpeningMode) => World,
) {
  const calibrated = w.usdPerCr && w.usdPerCr > 0 && Number.isFinite(w.usdPerCr)
  if (calibrated && w.cpiBase && w.serviceBasePrices) return
  const opening = create(w.seed, w.scenario ?? w.randomNations)
  w.serviceBasePrices ??= opening.serviceBasePrices
  if (!w.cpiBase) setConsumerBase(w, opening.cpiBase)
  if (calibrated) return
  w.usdPerCr = opening.usdPerCr
  if (w.accountsDay === undefined && w.day < START_DAY + 30)
    openingAccounts(w, opening)
  return opening
}
