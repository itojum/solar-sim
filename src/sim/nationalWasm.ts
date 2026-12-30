import type { liveWorld } from '../wasm/live'
import { aidRow } from './aidStudy'
import { YEAR } from './core'
import { newCycle } from './cycle'
import type { World } from './types'
type Live = ReturnType<typeof liveWorld>

export function cycleLedger(w: World, live: Live) {
  const active = Object.values(w.factions).filter(
    (f) => !f.mergedInto && f.accounts && f.cycle?.day !== w.day,
  )
  const events = new Map<string, string>()
  if (!active.length) return events
  const data = live.ledger(70, 80 * active.length, (row) => {
    for (const [i, f] of active.entries()) {
      const c = (f.cycle ??= newCycle())
      const k = 80 * i
      row.set(
        [
          f.accounts!.real,
          c.level,
          c.peak,
          c.recessions,
          c.collapses,
          c.flows.length,
          c.averages.length,
        ],
        k,
      )
      row.set(c.flows, k + 8)
      row.set(c.averages, k + 20)
    }
  })
  for (const [i, f] of active.entries()) {
    const k = 80 * i,
      c = f.cycle!
    c.day = w.day
    c.level = data[k + 1] as 0 | 1 | 2
    c.peak = data[k + 2]
    c.recessions = data[k + 3]
    c.collapses = data[k + 4]
    for (let j = 0; j < data[k + 5]; j++) c.flows[j] = data[k + 8 + j]
    for (let j = 0; j < data[k + 6]; j++) c.averages[j] = data[k + 20 + j]
    if (data[k + 7])
      events.set(f.id, ['', '不況', '経済崩壊', '景気回復'][data[k + 7]])
  }
  return events
}

export function bilateralLedger(w: World, live: Live) {
  const keys: [Record<string, number>, string][] = []
  const ids = new Map<Record<string, number>, Map<string, number>>()
  function account(book: Record<string, number>, other: string) {
    let positions = ids.get(book)
    if (!positions) ids.set(book, (positions = new Map()))
    const prior = positions.get(other)
    if (prior !== undefined) return prior
    const id = keys.length
    keys.push([book, other])
    positions.set(other, id)
    return id
  }
  for (const id in w.factions) {
    const book = w.factions[id].bilateral
    if (book) for (const other in book) account(book, other)
  }
  const deals: number[] = []
  for (const d of w.unposted ?? []) {
    if (d.seller === d.buyer || !(d.value > 0)) continue
    const a = w.factions[d.seller],
      b = w.factions[d.buyer]
    if (!a || !b || a.mergedInto || b.mergedInto) continue
    if (w.aidStudy && b.parentId) {
      const imports = aidRow(w.aidStudy, b.id).imports
      imports[a.id] = (imports[a.id] ?? 0) + d.value
    }
    deals.push(
      account((a.bilateral ??= {}), b.id),
      account((b.bilateral ??= {}), a.id),
      d.value,
    )
  }
  if (!keys.length) return
  const data = live.ledger(71, 2 + keys.length + deals.length, (row) => {
    row[0] = YEAR
    row[1] = keys.length
    for (const [i, [book, key]] of keys.entries()) row[2 + i] = book[key] ?? 0
    row.set(deals, 2 + keys.length)
  })
  for (const [i, [book, key]] of keys.entries()) {
    if (!data[2 + i]) delete book[key]
    else book[key] = data[2 + i]
  }
}

export function auditLedger(w: World, live: Live) {
  const active = Object.values(w.factions).filter(
    (f) => f.accounts?.audit && f.budget && !f.mergedInto,
  )
  if (!active.length) return
  const data = live.ledger(72, 67 * active.length, (row) => {
    for (const [i, f] of active.entries()) {
      const a = f.accounts!,
        d = a.audit!,
        g = f.budget!
      row.set(
        [
          d.procurement,
          g.research,
          g.payouts ?? 0,
          g.settlement ?? 0,
          a.household ?? 0,
          g.consumption,
          g.income,
          g.premiums ?? 0,
          d.payroll,
          a.intermediate,
          g.corporate,
          a.customs,
          g.social,
          g.subsidy ?? 0,
          g.interest,
          g.reparationsPaid ?? 0,
          g.reparationsReceived ?? 0,
          d.investment,
          d.inventory,
          a.imports,
          a.exports,
          a.gdp,
          d.surplus,
          d.wear,
          d.receivables,
        ],
        67 * i,
      )
      row.set(d.payments, 67 * i + 25)
    }
  })
  for (const [i, f] of active.entries()) {
    const d = f.accounts!.audit!,
      k = 67 * i
    for (let j = 0; j < 36; j++) d.payments[j] = data[k + 25 + j]
    d.government = data[k + 61]
    d.market = data[k + 62]
    d.income = data[k + 63]
    d.expenditure = data[k + 64]
    d.incomeGap = data[k + 65]
    d.expenseGap = data[k + 66]
  }
}
