import { shipNumber } from './shipColumns'
import { axisKeys } from '../data/values'
import type { liveWorld } from '../wasm/live'
import { aidRow, tryAid } from './aidStudy'
import { YEAR, relationKey } from './core'
import { changeSovereignty } from './sovereignty'
import type { Faction, World } from './types'

type Live = ReturnType<typeof liveWorld>
function participants(w: World) {
  const ids = new Set<string>()
  for (const war of w.wars) {
    ids.add(war.attacker)
    ids.add(war.defender)
  }
  return ids
}

// First identify viable successors and possible extinct states. Most months
// have no such states, so no diplomacy matrix crosses the boundary.
export function dissolutionPlans(w: World, live: Live) {
  const states = Object.values(w.factions)
  const ids = new Map(states.map((f, i) => [f.id, i]))
  const wars = participants(w)
  const n = states.length
  const input = [n, 0]
  for (const f of states)
    input.push(Number(!!f.mergedInto), Number(wars.has(f.id)), 0, 0)
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.status === 'abandoned') continue
    input.push(ids.get(b.ownerId) ?? n, b.population)
    input[1]++
  }
  for (const id in w.ships) {
    const s = w.ships[id]
    if (s.route) input.push(ids.get(s.ownerId) ?? n, shipNumber(s, 'passengers'))
  }
  const presence = live.ledger(109, input.length, (d) => d.set(input))
  const landed: number[] = [],
    vacant: number[] = [],
    links: number[] = []
  for (let i = 0; i < n; i++) {
    const merged = states[i].mergedInto
    const rank = presence[4 + 4 * i]
    if (rank) landed[rank - 1] = i
    if (!presence[5 + 4 * i]) vacant.push(i)
    links.push(merged ? (ids.get(merged) ?? -1) : rank ? -2 : -1)
  }
  const plans: { f: Faction; heir: Faction }[] = []
  if (!vacant.length || !landed.length) return plans
  const start = 2 + n + landed.length,
    width = 4 + landed.length
  const decisions = live.ledger(110, start + width * vacant.length, (data) => {
    data.set([n, landed.length])
    data.set(links, 2)
    data.set(landed, 2 + n)
    let j = start
    for (const i of vacant) {
      const f = states[i]
      data[j++] = i
      data[j++] = ids.get(f.overlordId ?? '') ?? -1
      data[j++] = ids.get(f.parentId ?? '') ?? -1
      data[j++] = -1
      for (const other of landed)
        data[j++] = w.relations[relationKey(f.id, states[other].id)] ?? 0
    }
  })
  for (let i = 0; i < vacant.length; i++) {
    const heir = states[decisions[start + width * i + 3]]
    if (heir) plans.push({ f: states[vacant[i]], heir })
  }
  return plans
}

// Structural decisions can rewrite bilateral books. Restart from the next
// country only after applying that transaction, preserving the AI order.
export function sovereigntyReview(w: World, live: Live) {
  const wars = participants(w)
  const countries = Object.values(w.factions).filter(
    (f) => !f.mergedInto && !wars.has(f.id),
  )
  let first = 0
  while (first < countries.length) {
    const living = new Set<string>()
    for (const id in w.bases) {
      const b = w.bases[id]
      if (b.population >= 1 && b.status !== 'abandoned') living.add(b.ownerId)
    }
    const patrons = new Set<string>()
    for (const id in w.factions) {
      const f = w.factions[id]
      if (!f.mergedInto && f.overlordId) patrons.add(f.overlordId)
    }
    const input = [axisKeys.length, YEAR]
    const rows: { a: Faction; partners: string[]; at: number }[] = []
    for (let i = first; i < countries.length; i++) {
      const a = countries[i]
      const partners = Object.keys(a.bilateral ?? {})
      if (a.overlordId && !partners.includes(a.overlordId))
        partners.push(a.overlordId)
      rows.push({ a, partners, at: input.length })
      input.push(
        Number(living.has(a.id)),
        Number(!!a.overlordId),
        w.day - (a.subjectSince ?? w.day),
        a.values.autonomy,
        a.accounts?.gdp ?? 0,
        Number(patrons.has(a.id)),
        partners.length,
        0,
        0,
        0,
        0,
        0,
      )
      for (const key of axisKeys) input.push(a.values[key])
      for (const id of partners) {
        const b = w.factions[id]
        const blocked = !living.has(id)
          ? 2
          : Number(
              !!(!b || b === a || b.mergedInto || b.overlordId || wars.has(id)),
            )
        input.push(
          a.bilateral?.[id] ?? 0,
          b?.accounts?.gdp ?? 0,
          blocked,
          w.relations[relationKey(a.id, id)] ?? 0,
          Number(a.overlordId === id),
        )
        for (const key of axisKeys) input.push(b?.values[key] ?? 0)
      }
    }
    const data = live.ledger(108, input.length, (d) => d.set(input))
    for (const { a, at, partners } of rows) {
      first++
      const action = data[at + 7],
        partner = partners[data[at + 8]]
      if (action === 0) {
        if (!a.overlordId && w.aidStudy && a.parentId)
          aidRow(w.aidStudy, a.id).noChange++
        continue
      }
      if (action === 3) {
        w.relations[relationKey(a.id, partner)] = data[at + 11]
        continue
      }
      if (action === 1) changeSovereignty(w, 'liberate', a.id, partner, 'ai')
      else if (action === 2) changeSovereignty(w, 'merge', a.id, partner, 'ai')
      else if (!tryAid(w, a, partner, data[at + 9]))
        changeSovereignty(w, 'vassalize', a.id, partner, 'ai')
      break
    }
  }
}
