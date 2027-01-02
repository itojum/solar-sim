import { initialCultures } from '../data/cultures'
import { baseIndex } from './baseIndex'
import { record, START_DAY } from './core'
import { createCultureTree, type CulturePopulation } from './cultures'
import type { CultureLedger } from './cultureLedger'
import type { World } from './types'

const initialTree = createCultureTree(initialCultures)
const schoolYear = 360
const qualifyingYears = 20

export type Candidate = {
  parent: string
  sources: string[]
  years: number
  announced?: boolean
  // Hundredths of a person by source culture, never fractional headcounts.
  carry: CulturePopulation
}

export type CommonEducation = {
  automatic?: boolean
  parentName?: string
  started: number
  reviewed?: number
  candidate?: Candidate
}

type Site = { id: string; ledger: CultureLedger }

function candidate(
  sites: Site[],
  tree: typeof initialTree,
  young: Set<string>,
  previous?: Candidate,
): Candidate | undefined {
  const counts = new Map<string, number>()
  let total = 0
  for (const { ledger } of sites) {
    total += ledger.total
    for (const id in ledger.people) {
      counts.set(id, (counts.get(id) ?? 0) + ledger.people[id])
    }
  }
  if (!total) return

  // Once started, retain the original constituency. Joining the parent
  // should not itself destroy support for the transition.
  if (previous && previous.years >= qualifyingYears) {
    const remaining = previous.sources.reduce(
      (sum, id) => sum + (counts.get(id) ?? 0),
      0,
    )
    if (
      remaining &&
      100 * (remaining + (counts.get(previous.parent) ?? 0)) >= 60 * total
    )
      return previous
  }

  const groups = leadingGroups(counts, total, young)
  if (!groups) return
  const parent = tree.nearestAncestor(groups, 25)
  if (!parent) return
  const sources = groups.filter((id) => id !== parent.id).sort()
  if (
    previous?.parent === parent.id &&
    previous.sources.length === sources.length &&
    sources.every((id, i) => id === previous.sources[i])
  ) {
    previous.years++
    return previous
  }
  return { parent: parent.id, sources, years: 1, carry: {} }
}

export function leadingGroups(
  counts: Map<string, number>,
  total: number,
  young: Set<string>,
) {
  let largest = 0
  for (const n of counts.values()) largest = Math.max(largest, n)
  const groups: string[] = []
  let support = 0
  for (const [id, n] of counts) {
    if (
      young.has(id) ||
      id === 'unrecorded' ||
      n * 100 < 15 * total ||
      n * 2 < largest
    )
      continue
    groups.push(id)
    support += n
  }
  if (groups.length < 2 || support * 100 < 60 * total) return
  return groups.sort()
}

// Allocate the national 1% quota to sites by largest remainder. The target
// is never a source, so additions cannot trigger a second conversion.
export function convert(sites: Site[], path: Candidate) {
  let transferred = 0
  for (const source of path.sources) {
    const rows = []
    let fractions = path.carry[source] ?? 0
    for (const { id, ledger } of sites) {
      const n = ledger.people[source]
      if (!n) continue
      const rest = n % 100
      rows.push({ id, ledger, count: Math.floor(n / 100), rest })
      fractions += rest
    }
    const extra = Math.floor(fractions / 100)
    path.carry[source] = rows.length ? fractions % 100 : 0
    if (extra) rows.sort((a, b) => b.rest - a.rest || (a.id < b.id ? -1 : 1))
    for (let i = 0; i < rows.length; i++) {
      const { ledger, count } = rows[i]
      const n = count + Number(i < extra)
      if (!n) continue
      const people = ledger.people
      people[source] -= n
      people[path.parent] = (people[path.parent] ?? 0) + n
      transferred += n
      if (!people[source]) {
        delete people[source]
        delete ledger.growth[source]
        delete ledger.migration[source]
      }
    }
  }
  return transferred
}

export function reviewParentCultures(
  w: World,
  tree = initialTree,
  young = new Set<string>(),
  fusing = new Set<string>(),
) {
  if (w.scenario !== 'countries' || (w.day - START_DAY) % schoolYear) return
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto || w.educationOptOut?.[id]) {
      if (w.commonEducation) delete w.commonEducation[id]
      continue
    }
    const policy = w.commonEducation?.[id]
    if (
      policy &&
      (w.day - policy.started < schoolYear || policy.reviewed === w.day)
    )
      continue
    const previous =
      policy?.reviewed === w.day - schoolYear ? policy.candidate : undefined
    const sites: Site[] = []
    let need = 0
    let served = 0
    for (const b of baseIndex(w).byOwner.get(id) ?? []) {
      if (b.status === 'abandoned' || !b.cultures?.total) continue
      sites.push({ id: b.id, ledger: b.cultures })
      const training = b.serviceMarket?.['教育・職業訓練']
      if (training?.need) {
        need += training.need
        served += Math.min(training.need, training.served)
      }
    }
    const path = candidate(sites, tree, young, previous)
    if (!policy) {
      if (path && need > 0 && served >= 0.7 * need) {
        const policies = (w.commonEducation ??= {})
        policies[id] = { started: w.day, automatic: true }
        record(w, 'development', f.name + 'が共通教育を導入', [id])
      }
      continue
    }
    policy.reviewed = w.day
    policy.candidate = path
    policy.parentName = path
      ? tree.nearestAncestor([path.parent], 0)?.name
      : undefined
    if (!path || path.years < qualifyingYears) continue
    const n = convert(
      sites.filter((site) => !fusing.has(site.id)),
      path,
    )
    if (n && !path.announced) {
      const name = policy.parentName
      record(
        w,
        'development',
        f.name + 'で共通教育による' + name + '文化への移行が始まる',
        [id],
      )
      path.announced = true
    }
  }
}
