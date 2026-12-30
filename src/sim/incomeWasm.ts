import type { Base } from './types'
import { baseIndex } from './baseIndex'
import { START_DAY } from './core'
import { consumerBasket } from './cpi'
import { readClaims, recordOf, type IncomeRecord } from './incomeAssets'
import type { Households } from './households'
import type { World } from './types'
import type { liveWorld } from '../wasm/live'

export function incomeLedger(w: World, live: ReturnType<typeof liveWorld>) {
  const quarter = (w.day - START_DAY) % 90 === 0
  const entries: number[] = []
  const balances: number[] = []
  const index = new Map<IncomeRecord | Households, number>()
  function post(target: IncomeRecord | Households, amount: number) {
    let id = index.get(target)
    if (id === undefined) {
      id = balances.length
      index.set(target, id)
      balances.push('groups' in target ? (target.mortgage ?? 0) : target.stakes)
    }
    entries.push(id, amount)
  }
  const rows: IncomeRecord[] = []
  const data: number[] = [0, 0]
  const baskets = [
    0,
    consumerBasket.length,
    ...consumerBasket.map(([, amount]) => amount),
  ]
  for (const b of baseIndex(w).all) {
    const h = b.households
    if (!h || b.unmanned || b.status === 'abandoned') continue
    baskets[0]++
    const p = b.plant
    baskets.push(h.groups.length, p?.consumerBase ?? 0)
    for (const [item] of consumerBasket)
      baskets.push(p?.price[item] ?? 0, p?.quality?.[item] ?? 1)
    h.mortgage = 0
    for (const [i, g] of h.groups.entries()) {
      const r = recordOf(g)
      if (w.day === START_DAY) g.bonds = g.capitalIncome = 0
      r.population = g.population
      r.savings = g.savings
      r.stakes = r.shares = 0
      rows.push(r)
      data.push(
        g.population,
        g.wages,
        g.support,
        g.benefits,
        g.dividends,
        g.companyTransfer ?? 0,
        g.capitalIncome ?? 0,
        i === 0 ? (b.occupations?.inKind ?? 0) : 0,
        0,
        r.residents,
        r.purchasing,
        Number(quarter || !r.cutoffs.length),
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
      )
      if (g.companyTransfer) g.companyTransfer = 0
      const position = balances.length
      balances.push(0)
      for (const bank in g.fundUnits) entries.push(position, g.fundUnits[bank])
    }
  }
  readClaims(w, post, post)
  data[0] = rows.length
  data[1] = balances.length
  const offset = data.length + baskets.length
  const result = live.ledger(
    73,
    offset + balances.length + entries.length,
    (buffer) => {
      buffer.set(data)
      buffer.set(baskets, data.length)
      buffer.set(balances, offset)
      buffer.set(entries, offset + balances.length)
    },
  )
  for (const [i, r] of rows.entries()) {
    const k = 2 + 21 * i
    r.residents = result[k + 9]
    r.purchasing = result[k + 10]
    r.disposable = result[k + 12]
    r.shares = result[offset + i]
    if (result[k + 11])
      for (let j = 0; j < 8; j++) r.cutoffs[j] = result[k + 13 + j]
  }
  for (const [target, i] of index) {
    if ('groups' in target) target.mortgage = result[offset + i]
    else target.stakes = result[offset + i]
  }
}

export function distributeBalances(
  live: ReturnType<typeof liveWorld>,
  sites: Base[],
) {
  const transfers: { h: Households; funds: string[] }[] = []
  let words = 0
  for (const b of sites) {
    const h = b.households
    if (
      !h ||
      !h.groups.some((g) => g.population <= 0) ||
      !h.groups.some((g) => g.population > 0)
    )
      continue
    const issuers = new Set<string>()
    for (const src of h.groups)
      if (src.population <= 0) for (const id in src.fundUnits) issuers.add(id)
    transfers.push({ h, funds: [...issuers] })
    words += 2 + h.groups.length * (10 + issuers.size)
  }
  if (!words) return
  const data = live.ledger(87, words, (row) => {
    let k = 0
    for (const { h, funds } of transfers) {
      row[k++] = funds.length
      row[k++] = h.groups.length
      for (const g of h.groups) {
        row.set(
          [
            g.population,
            g.savings,
            g.capitalIncome ?? 0,
            g.dividends,
            g.wages,
            g.support,
            g.spent,
            g.essential,
            g.optional,
            g.serviceOrder ?? 0,
          ],
          k,
        )
        k += 10
        for (const id of funds) row[k++] = g.fundUnits?.[id] ?? 0
      }
    }
  })
  let k = 0
  for (const { h, funds } of transfers) {
    k += 2
    for (const g of h.groups) {
      k++
      g.savings = data[k++]
      g.capitalIncome = data[k++]
      g.dividends = data[k++]
      g.wages = data[k++]
      g.support = data[k++]
      g.spent = data[k++]
      g.essential = data[k++]
      g.optional = data[k++]
      g.serviceOrder = data[k++]
      if (g.population <= 0) {
        g.fundUnits = undefined
        k += funds.length
      } else for (const id of funds) (g.fundUnits ??= {})[id] = data[k++]
    }
  }
}
