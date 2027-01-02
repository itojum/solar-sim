import { earthCountries } from '../data/earthCountries'
import { bodyNames, record, relationKey, YEAR } from './core'
import {
  applicableClauses,
  eligibleParties,
  type Union,
  type UnionClause,
} from './unions'
import type { Base, War, World } from './types'

const homes = new Map(
  earthCountries.flatMap((c) =>
    c.cities.map((b) => [b.id, { country: c.id, area: b.area }] as const),
  ),
)
export function theater(w: World, b: Base) {
  const city = b.cityId ? homes.get(b.cityId) : undefined
  return {
    body: b.bodyId,
    orbit: b.kind === 'station',
    area: city?.area,
    memberHomeland: !!city && city.country === w.factions[b.ownerId].countryId,
  }
}

export type Mediation = {
  attacker: string
  defender: string
  target: string
  union: string
  until: number
  days: number
}
export function influence(
  members: string[],
  gdp: Map<string, number>,
  population: Map<string, number>,
  contributions: Map<string, number>,
) {
  const share = (values: Map<string, number>) => {
    const value = (id: string) => Math.max(0, values.get(id) ?? 0)
    const total = members.reduce((s, id) => s + value(id), 0)
    return (id: string) => (total ? value(id) / total : 1 / members.length)
  }
  const income = share(gdp),
    people = share(population),
    paid = share(contributions)
  return new Map(
    members.map((id) => [
      id,
      40 * income(id) + 30 * people(id) + 20 * paid(id) + 10 / members.length,
    ]),
  )
}

// No real contribution ledger yet. The zero-denominator rule gives
// equal contribution shares. Uncommitted voters count against approval.
function approval(
  w: World,
  u: Union,
  c: UnionClause,
  a: string,
  d: string,
  days: number,
) {
  const members = eligibleParties(u, c, w.day).filter(
    (id) => w.factions[id] && !w.factions[id].mergedInto,
  )
  const pop = new Map<string, number>()
  for (const b of Object.values(w.bases))
    if (b.status !== 'abandoned')
      pop.set(b.ownerId, (pop.get(b.ownerId) ?? 0) + b.population)
  const weights = influence(
    members,
    new Map(members.map((id) => [id, w.factions[id].accounts?.gdp ?? 0])),
    pop,
    new Map(),
  )
  let yes = 0,
    total = 0
  for (const [id, weight] of weights) {
    if (id === a || id === d) continue
    total += weight
    const friend = w.relations[relationKey(a, id)] ?? 0
    const foe = w.relations[relationKey(d, id)] ?? 0
    if (friend >= 15 && foe <= -45) yes += weight
  }
  return total > 0 && (days === 180 ? 3 * yes >= 2 * total : 2 * yes > total)
}

export function allowExpedition(w: World, a: string, b: Base) {
  const ledger = w.unionLedger
  if (!ledger) return true
  const d = b.ownerId,
    site = theater(w, b)
  const active = (ledger.mediations ??= [])
  const match = (m: Mediation) =>
    m.attacker === a && m.defender === d && m.target === b.id
  const reviews: { u: Union; c: UnionClause; days: number }[] = []
  for (const u of ledger.unions) {
    for (const c of applicableClauses(u, w.day, a, d, site)) {
      if (
        c.name === '停戦' ||
        c.name === '不可侵' ||
        c.name === '先制宣戦の禁止'
      )
        return false
      const days =
        c.name === '30日の調停'
          ? 30
          : c.name === '90日の調停と第三国承認'
            ? 90
            : c.name === '全面戦争禁止と局地戦の審議'
              ? 180
              : 0
      if (days) reviews.push({ u, c, days })
    }
  }
  // A withdrawal does not cancel a running cooling-off period.
  let permitted = !active.some((m) => match(m) && m.until > w.day)
  for (const { u, c, days } of reviews) {
    const prior = active.find(
      (m) => match(m) && m.union === u.id && m.days === days,
    )
    if (!prior) {
      active.push({
        attacker: a,
        defender: d,
        target: b.id,
        union: u.id,
        days,
        until: w.day + days,
      })
      record(
        w,
        'diplomacy',
        u.name + 'が' + b.name + 'への遠征を巡り' + days + '日の調停を開始',
        [a, d, b.id],
        b.bodyId,
      )
      permitted = false
    } else if (
      prior.until > w.day ||
      (days > 30 && !approval(w, u, c, a, d, days))
    )
      permitted = false
  }
  return permitted
}

export function finishReview(w: World, a: string, d: string) {
  const l = w.unionLedger
  if (l?.mediations)
    l.mediations = l.mediations.filter(
      (m) => !(m.attacker === a && m.defender === d),
    )
}

// Only the two belligerents and the target body are bound. A bilateral
// ceasefire covers both the surface and orbit of that body.
export function agreeArmistice(w: World, war: War) {
  const { attacker: a, defender: d } = war
  const until = w.day + 4 * YEAR
  const ledger = w.unionLedger
  if (!ledger) {
    w.factions[a].truce = w.factions[d].truce = until
    return
  }
  const body = w.bases[war.targetId].bodyId
  const since = w.day
  const countries = [a, d]
  const id = 'truce-' + war.started + '-' + war.shipId
  if (ledger.unions.some((u) => u.id === id)) return
  const agreement: Union = {
    id,
    name: (bodyNames[body] ?? body) + '停戦協定',
    level: 1,
    admission: [],
    members: countries.map((country) => ({ country, since, until })),
    clauses: [
      {
        name: '停戦',
        scope: { kind: 'body', body, orbit: true },
        required: true,
        ratified: countries,
        since,
        until,
      },
    ],
  }
  ledger.unions = [
    ...ledger.unions.filter(
      (u) =>
        !u.id.startsWith('truce-') ||
        u.members.some((m) => m.until === undefined || m.until > w.day),
    ),
    agreement,
  ]
}
