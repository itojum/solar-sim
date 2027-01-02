import { housingOutput } from '../sim/housing'
import { inputs } from '../sim/clientServices'
import { serviceOutput } from '../sim/services'
import { indicatorsFor } from './indicators'
import { resources } from '../sim/core'
import type { Base, World } from '../sim/types'
import type { Accounts as Ledger, Deal } from '../sim/accounts'
import { processRecipe, products } from '../sim/products'
import { YEAR } from '../sim/core'
import type { Save } from '../worker/types'
import { names, planets } from './common'
export const scopes = { nation: '国家', body: '天体', base: '拠点' }
export type Scope = keyof typeof scopes
export type Entry = {
  id: string
  name: string
  population: number
  bases: Base[]
  ledger?: Ledger
}
export const total = (
  a: Ledger | undefined,
  k: keyof Pick<
    Ledger,
    'gdp' | 'gross' | 'intermediate' | 'imports' | 'exports' | 'real'
  >,
) => a?.[k] ?? -Infinity
const annual = YEAR / 30

export function entities(w: World, scope: Scope, initial?: string) {
  const rows = new Map<string, Entry>()
  function add(id: string, name: string, ledger?: Ledger) {
    const row: Entry = { id, name, ledger, population: 0, bases: [] }
    rows.set(id, row)
  }
  if (scope === 'nation')
    for (const f of Object.values(w.factions)) add(f.id, f.name, f.accounts)
  if (scope === 'body')
    for (const id of planets)
      if (w.bodyAccounts?.[id] || id === initial)
        add(id, names[id], w.bodyAccounts?.[id])
  for (const b of Object.values(w.bases)) {
    const id =
      scope === 'nation' ? b.ownerId : scope === 'body' ? b.bodyId : b.id
    if (!rows.has(id))
      add(
        id,
        scope === 'body' ? names[id] : b.name,
        scope === 'base' ? b.accounts : w.bodyAccounts?.[id],
      )
    const row = rows.get(id)!
    row.bases.push(b)
    row.population += b.population
  }
  return Array.from(rows.values()).sort(
    (a, b) =>
      total(b.ledger, 'gdp') - total(a.ledger, 'gdp') ||
      b.population - a.population,
  )
}

// Reconcile each input to the finished products that used it, before summing
// industries. Costs with no recipe match remain a separately disclosed item.
export function productSummary(bases: Base[], ledger?: Ledger) {
  const items = products.map((p, i) => ({
    ...p,
    id: i,
    weight: 0,
    weighted: 0,
    sum: 0,
    count: 0,
    domestic: undefined as number | undefined,
    freight: undefined as number | undefined,
    freightWeighted: 0,
    freightSum: 0,
    freightKnown: false,
    made: 0,
    used: 0,
    inputs: 0,
    forecast: undefined as number | undefined,
    plan: undefined as number | undefined,
    orders: undefined as number | undefined,
    sharedUnits: 0,
    sharedCost: 0,
    stock: 0,
    gross: 0,
    cost: 0,
    exports: ledger?.outgoing[i] ?? 0,
    imports: ledger?.incoming[i] ?? 0,
  }))
  const required = new Float64Array(products.length)
  let shared = 0,
    service = 0,
    housing = 0,
    officeSales = 0,
    officePurchases = 0,
    publicCost = 0,
    privateCost = 0
  for (const b of bases) {
    const plant = b.plant
    if (!plant || b.status === 'abandoned') continue
    const period = plant.periodServices
    housing += (period?.housing ?? housingOutput(b)) * annual
    service +=
      ((period?.household ?? serviceOutput(b)) + (b.academy?.spent ?? 0)) *
      annual
    officeSales +=
      (period?.officeSales ?? b.businessOffice?.sales ?? 0) * annual
    officePurchases +=
      (period?.officePurchases ??
        (b.businessOffice?.purchases ?? 0) + inputs(b)) * annual
    publicCost +=
      (period?.publicCost ?? b.infrastructure?.publicCost ?? 0) * annual
    privateCost +=
      (period?.privateCost ?? b.infrastructure?.privateCost ?? 0) * annual
    required.fill(0)
    for (const p of items) {
      const i = p.id,
        price = plant.price[i],
        weight = plant.target[i]
      p.weight += weight
      p.weighted += weight * price
      p.sum += price
      p.count++
      const freight = plant.freight?.[i]
      if (freight != null) {
        p.freightKnown = true
        p.freightWeighted += freight * weight
        p.freightSum += freight
      }
      const forecast = plant.forecast?.[i],
        plan = plant.plan?.[i]
      if (forecast != null) {
        p.forecast = (p.forecast ?? 0) + forecast
        p.orders = (p.orders ?? 0) + (b.supplyOrders?.[i] ?? 0)
      }
      if (plan != null) p.plan = (p.plan ?? 0) + plan
      p.made += plant.made[i]
      p.used += plant.used[i]
      p.inputs += plant.inputs[i]
      p.stock += i < 5 ? b.stock[resources[i]] : plant.stock[i]
      p.gross += (plant.periodGross?.[i] ?? price * plant.made[i]) * annual
      for (const [j, q] of processRecipe(b, p.id))
        required[j] += q * plant.made[i]
    }
    for (const p of items) {
      if (!required[p.id] && plant.inputs[p.id] > 0) {
        const cost =
          (plant.periodInputs?.[p.id] ??
            plant.inputs[p.id] * plant.price[p.id]) * annual
        p.sharedUnits += plant.inputs[p.id]
        p.sharedCost += cost
        shared += cost
      }
      for (const [j, q] of processRecipe(b, p.id))
        if (required[j] > 0)
          p.cost +=
            (plant.periodInputs?.[j] ?? plant.price[j] * plant.inputs[j]) *
            annual *
            ((plant.made[p.id] * q) / required[j])
    }
  }
  const groups = new Map<string, { gross: number; cost: number }>()
  for (const item of items) {
    if (item.count)
      item.domestic =
        item.weight > 0 ? item.weighted / item.weight : item.sum / item.count
    if (item.count && item.freightKnown)
      item.freight =
        item.weight > 0
          ? item.freightWeighted / item.weight
          : item.freightSum / item.count
    const g = groups.get(item.group) ?? { gross: 0, cost: 0 }
    g.gross += item.gross
    g.cost += item.cost
    groups.set(item.group, g)
  }
  if (housing) groups.set('居住サービス', { gross: housing, cost: 0 })
  if (officeSales)
    groups.set('企業向けサービス', { gross: officeSales, cost: 0 })
  if (officePurchases)
    groups.set('企業のサービス投入', { gross: 0, cost: officePurchases })
  if (publicCost || privateCost)
    groups.set('インフラ', {
      gross: publicCost + privateCost,
      cost: privateCost,
    })
  if (service) groups.set('サービス', { gross: service, cost: 0 })
  const trade = (key: 'tradeOutput' | 'tradeInputs') =>
    ledger?.[key] ?? bases.reduce((s, b) => s + (b.accounts?.[key] ?? 0), 0)
  const margin = trade('tradeOutput'),
    supplies = trade('tradeInputs')
  if (margin || supplies)
    groups.set('商業・運輸', { gross: margin, cost: supplies })
  if (shared) groups.set('共通投入', { gross: 0, cost: shared })
  const industry = Array.from(groups, ([name, { gross, cost }]) => ({
    name,
    gross,
    cost,
    added: gross - cost,
  })).sort((a, b) => b.added - a.added)
  return { items, industry }
}

export function development(
  save: Save,
  scope: Scope,
  row: Entry,
  average = false,
  years = 0,
) {
  return indicatorsFor(
    save,
    (sample) => ({
      nominal: sample.gdp?.[scope][row.id] ?? null,
      real: sample.realGdp?.[scope][row.id] ?? null,
      cpi: sample.cpi?.[row.id] ?? null,
    }),
    {
      nominal: row.ledger?.gdp ?? null,
      real: row.ledger?.real ?? null,
      cpi: row.ledger?.cpi ?? null,
    },
    average,
    years,
  )
}

function matchesEndpoint(w: World, scope: Scope, id: string) {
  return (base: string, nation: string) =>
    id ===
    (scope === 'nation'
      ? nation
      : scope === 'body'
        ? w.bases[base]?.bodyId
        : base)
}
export function regionalAgreements(w: World, scope: Scope, id: string) {
  const match = matchesEndpoint(w, scope, id)
  const rank = { 有効: 0, 保留: 1, 終了: 2 }
  return Object.entries(w.agreements ?? {})
    .filter(([, a]) => match(a.from, a.seller) || match(a.to, a.buyer))
    .sort(
      ([, a], [, b]) =>
        rank[a.state] - rank[b.state] ||
        (a.state === '終了' ? b.expires - a.expires : a.next - b.next),
    )
}

export function partners(w: World, scope: Scope, id: string) {
  const totals = new Map<string, { sales: number; orders: number }>()
  const recent: Deal[] = []
  const partner = (key: string) => {
    const r = totals.get(key) ?? { sales: 0, orders: 0 }
    totals.set(key, r)
    return r
  }
  const match = matchesEndpoint(w, scope, id)
  const contracts = new Map<string, Set<string>>()
  for (const a of Object.values(w.agreements ?? {})) {
    if (a.seller === a.buyer) continue
    function register(key: string) {
      const states = contracts.get(key) ?? new Set<string>()
      states.add(a.state)
      contracts.set(key, states)
      partner(key)
    }
    if (match(a.from, a.seller)) register(a.buyer)
    if (match(a.to, a.buyer)) register(a.seller)
  }
  for (const d of w.deals ?? []) {
    if (d.seller === d.buyer) continue
    const sale = match(d.from, d.seller),
      purchase = match(d.to, d.buyer)
    if (sale) partner(d.buyer).sales += d.value
    if (purchase) partner(d.seller).orders += d.value
    if (sale || purchase) recent.push(d)
  }
  return {
    totals: [...totals].sort(
      ([, a], [, b]) => b.sales + b.orders - a.sales - a.orders,
    ),
    contracts,
    recent: recent.reverse(),
  }
}

export function solarGDP(w: World) {
  if (w.accountsDay === undefined) return undefined
  return Object.values(w.bodyAccounts ?? {}).reduce((sum, a) => sum + a.gdp, 0)
}

// Inventory costs and the cost of manufacturing one more unit have different
// denominators. Empty warehouses cannot change the average carrying cost.
export function costRows(bases: Base[]) {
  return products.map(({ name, group }, id) => {
    let units = 0,
      value = 0,
      freightUnits = 0,
      totalFreight = 0,
      direct = 0
    let produced = 0,
      outputCost = 0,
      outputPrice = 0,
      quoted = 0,
      costSum = 0,
      priceSum = 0
    let reporting = 0,
      halted = 0
    for (const b of bases) {
      const p = b.plant
      if (!p || b.status === 'abandoned') continue
      const stock = id < resources.length ? b.stock[resources[id]] : p.stock[id]
      const carrying = p.unitCost?.[id]
      if (stock > 0 && carrying != null) {
        units += stock
        value += stock * carrying
        const embedded = p.embeddedFreight?.[id]
        if (embedded != null) {
          freightUnits += stock
          totalFreight += stock * embedded
          direct += stock * (p.stockFreight?.[id] ?? 0)
        }
      }
      const cost = p.productionCost?.[id]
      if (cost != null) {
        quoted++
        const made = p.made[id]
        produced += made
        outputCost += made * cost
        outputPrice += made * p.price[id]
        costSum += cost
        priceSum += p.price[id]
      }
      if (p.halted?.[id] != null) {
        reporting++
        if (p.halted[id]) halted++
      }
    }
    const productionCost =
      produced > 0
        ? outputCost / produced
        : quoted
          ? costSum / quoted
          : undefined
    const price =
      produced > 0
        ? outputPrice / produced
        : quoted
          ? priceSum / quoted
          : undefined
    const margin =
      price != null && productionCost != null
        ? price - productionCost
        : undefined
    const known = freightUnits > 0 && freightUnits === units
    return {
      id,
      name,
      group,
      produced,
      price,
      productionCost,
      margin,
      reporting,
      halted,
      unitCost: units > 0 ? value / units : undefined,
      embeddedFreight: known ? totalFreight / units : undefined,
      directFreight: known ? direct / units : undefined,
      indirectFreight: known
        ? Math.max(0, totalFreight - direct) / units
        : undefined,
    }
  })
}
