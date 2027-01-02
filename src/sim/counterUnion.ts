import type { World } from './types'
import { record, YEAR, relationKey } from './core'
import { unionClauses, type ClauseName } from '../data/unionClauses'
import {
  eligibleParties,
  electorate,
  type Union,
  type UnionClause,
} from './unions'
import { infamyAt, type InterestIndex } from './diplomaticIncidents'
import { earthRegions } from './interestRegions'
import type { Armament } from './armament'

const defence = '対象国と戦域を限る共同参戦'
type Purpose = '侵略' | '軍拡' | '輸入依存' | '政治圧力'
export type Counter = {
  purpose: Purpose
  region: string
  target: string
  parties: string[]
  union: string
  since: number
  lastEvent: number
  review: number
  low: number
  defence: boolean
}

export function aggressionVote(
  infamy: number,
  interest: number,
  friendship: number,
  victim: boolean,
  dependence: number,
) {
  return (
    0.4 * Math.min(100, infamy) +
    0.4 * (victim ? 100 : interest) -
    0.2 * friendship +
    (victim ? 20 : 0) -
    Math.min(30, dependence)
  )
}

function enemies(w: World, a: string, b: string) {
  return w.wars.some((war) => {
    const all = war.campaign?.participants
    if (!all)
      return (
        (war.attacker === a && war.defender === b) ||
        (war.attacker === b && war.defender === a)
      )
    const first = all.find((p) => p.country === a && p.settled === undefined)
    return (
      first &&
      all.some(
        (p) =>
          p.country === b && p.settled === undefined && p.side !== first.side,
      )
    )
  })
}

function conflicting(w: World, id: string, target: string) {
  return w.unionLedger!.unions.some((u) =>
    u.clauses.some((c) => {
      if (c.name !== defence && c.name !== '独立・中立保証') return false
      const parties = eligibleParties(u, c, w.day)
      return parties.includes(id) && parties.includes(target)
    }),
  )
}

const purposeTerms: Record<Purpose, ClauseName[]> = {
  侵略: [defence],
  軍拡: ['軍備の集計報告', '定例会議', '仲裁'],
  輸入依存: ['緊急供給', '最低購入量', '救援物資の共同備蓄'],
  政治圧力: ['自治保障の協議', '仲裁'],
}

export function organize(
  w: World,
  purpose: Purpose,
  region: string,
  target: string,
  willing: string[],
  lastEvent: number,
  ratify = false,
) {
  const ledger = w.unionLedger
  const book = w.armament
  if (!ledger || !book || !w.factions[target] || w.factions[target].mergedInto)
    return
  const old = book.counters.find(
    (a) => a.purpose === purpose && a.target === target && a.region === region,
  )
  if (old) {
    old.lastEvent = Math.max(old.lastEvent, lastEvent)
    return
  }
  const joint = purpose === '侵略' || (purpose === '軍拡' && ratify)
  const parties: string[] = []
  for (const id of new Set(willing)) {
    const f = w.factions[id]
    if (!f || f.mergedInto || id === target || f.overlordId === target) continue
    if (parties.some((other) => enemies(w, other, id))) continue
    if (joint && conflicting(w, id, target)) continue
    parties.push(id)
  }
  if (parties.length < 2) return
  const since = w.day
  const level = joint ? 2 : 1
  const host = ledger.unions.find((u) => {
    if (
      u.level < level ||
      u.level === 6 ||
      u.id.startsWith('arms-') ||
      u.id.startsWith('counter-') ||
      u.clauses.some((c) => c.name === '停戦')
    )
      return false
    const members = electorate(u, since)
    return (
      !members.includes(target) && parties.every((id) => members.includes(id))
    )
  })
  const u: Union = host ?? {
    id: 'counter-' + [purpose, region, target, since].join('-'),
    name: w.factions[target].name + 'への対抗協定（' + purpose + '）',
    admission: ['協力'],
    level,
    members: parties.map((country) => ({ country, since })),
    clauses: [],
  }
  const names = purposeTerms[purpose].filter(name => unionClauses[name].level <= u.level)
  if (joint && purpose !== '侵略') names.push(defence)
  const area = earthRegions.find((r) => r === region)
  const scope: UnionClause['scope'] = area
    ? { kind: 'area', area }
    : { kind: 'body', body: region, orbit: true }
  const key = [purpose, region, target, since].join('-')
  for (const name of names)
    u.clauses.push({
      name,
      required: !host,
      ratified: [...parties],
      since,
      scope: { ...scope },
      targets: [target],
      counter: key,
    })
  ledger.unions = host ? [...ledger.unions] : [...ledger.unions, u]
  const a: Counter = {
    purpose,
    region,
    target,
    parties,
    union: u.id,
    since,
    lastEvent,
    review: since + 360,
    low: 0,
    defence: joint,
  }
  book.counters.push(a)
  record(
    w,
    'diplomacy',
    u.name + 'で' + purpose + 'への対抗条項を批准',
    parties,
  )
  return a
}

function live(w: World, id: string) {
  return !!w.factions[id] && !w.factions[id].mergedInto
}

function update(w: World, book: Armament) {
  const ledger = w.unionLedger!
  book.counters = book.counters.filter((a) => {
    const u = ledger.unions.find((u) => u.id === a.union)
    if (!u) return false
    const key = [a.purpose, a.region, a.target, a.since].join('-')
    const clause = u.clauses.find((c) => c.counter === key)
    if (!clause) return false
    a.parties = eligibleParties(u, clause, w.day).filter((id) => live(w, id))
    const target = a.target
    const valid =
      live(w, target) && a.parties.length >= 2 && !a.parties.includes(target)
    if (valid) {
      if (a.purpose === '侵略') {
        for (const r of w.incidents?.recent ?? [])
          if (
            r.actor === target &&
            r.regions.includes(a.region) &&
            r.day > a.lastEvent
          )
            a.lastEvent = r.day
      } else {
        const low = a.parties.every((id) => {
          const row = book.reviews[id]?.[target]
          if (!row) return true
          if (a.purpose === '軍拡') return row.independentLow
          if (a.purpose === '輸入依存') return row.dependence < 0.2
          return !row.threat.reasons.some(
            (r) =>
              r.kind === 'autonomy' ||
              r.kind === 'demand' ||
              r.kind === 'sanctions',
          )
        })
        a.low = low ? a.low + 1 : 0
      }
      if (w.day < a.review) return true
      a.review = w.day + 360
      const end =
        a.purpose === '侵略'
          ? w.day - a.lastEvent >= 5 * YEAR &&
            (!w.incidents || infamyAt(w.incidents, target, w.day) < 25)
          : a.low >= (a.purpose === '政治圧力' ? 12 : 36)
      if (!end || (a.defence && a.parties.some((id) => enemies(w, id, target))))
        return true
    }
    u.clauses = u.clauses.filter((c) => c.counter !== key)
    if (!u.clauses.some((c) => c.until === undefined || c.until > w.day))
      ledger.unions = ledger.unions.filter((other) => other !== u)
    record(
      w,
      'diplomacy',
      u.name + 'の対抗条項が満了（' + a.purpose + '）',
      a.parties,
    )
    return false
  })
}

function respond(w: World, interests: InterestIndex) {
  const incident = w.incidents
  if (!incident) return
  const cases = new Map<
    string,
    { target: string; region: string; victims: Set<string>; day: number }
  >()
  for (const r of incident.recent) {
    if (w.day - r.day > YEAR * 5 || infamyAt(incident, r.actor, w.day) < 50)
      continue
    if (
      !r.violations.some(
        (v) =>
          v.kind === 'localWar' ||
          v.kind === 'totalWar' ||
          v.kind === 'ceasefire',
      )
    )
      continue
    for (const region of r.regions) {
      const key = r.actor + ':' + region
      const c = cases.get(key) ?? {
        target: r.actor,
        region,
        victims: new Set<string>(),
        day: r.day,
      }
      c.victims.add(r.victim)
      c.day = Math.max(c.day, r.day)
      cases.set(key, c)
    }
  }
  for (const { target, region, victims, day } of cases.values()) {
    const interested = interests.get(region)
    const willing: string[] = []
    for (const id of new Set([...victims, ...(interested?.keys() ?? [])])) {
      const f = w.factions[id]
      if (!f || id === target || f.mergedInto) continue
      const interest = interested?.get(id)?.score ?? 0
      if (interest < 50 && !victims.has(id)) continue
      const total = Object.values(f.bilateral ?? {}).reduce((a, b) => a + b, 0)
      const vote = aggressionVote(
        infamyAt(incident, target, w.day),
        interest,
        w.relations[relationKey(id, target)] ?? 0,
        victims.has(id),
        total ? (100 * (f.bilateral?.[target] ?? 0)) / total : 0,
      )
      if (vote >= 60) willing.push(id)
    }
    organize(w, '侵略', region, target, willing, day)
  }
}

export function counterReview(
  w: World,
  book: Armament,
  interests: InterestIndex,
) {
  if (!w.unionLedger) return
  update(w, book)
  const last = w.incidents?.recent.at(-1)?.actionId
  const annual = w.day >= book.nextCouncil
  if (annual || last !== book.lastIncident) {
    respond(w, interests)
    book.lastIncident = last
  }
  // An ultimatum may be withdrawn before the yearly review. Discuss it
  // monthly during active wars as well as at regular sessions.
  if (!annual && !w.wars.length) return
  if (annual) book.nextCouncil = w.day + 360
  const invitations = new Map<
    string,
    { purpose: Purpose; target: string; region: string; ids: string[] }
  >()
  for (const id in book.reviews) {
    const f = w.factions[id]
    const home = w.bases[f.capitalId]
    if (!home || f.overlordId || f.mergedInto) continue
    for (const target in book.reviews[id]) {
      const { threat, policy, dependence } = book.reviews[id][target]
      const invite = (purpose: Purpose, region: string) => {
        const key = purpose + ':' + target + ':' + region
        const req = invitations.get(key) ?? { purpose, target, region, ids: [] }
        req.ids.push(id)
        invitations.set(key, req)
      }
      if (threat.canSeekMediation) invite('政治圧力', home.bodyId)
      if (!annual) continue
      const deployment = threat.reasons.find(
        (r) => r.kind === 'deployment' && r.points === threat.score,
      )
      if (
        policy.high === 3 &&
        deployment?.kind === 'deployment' &&
        (f.budget?.reserves ?? 0) > 0
      )
        invite('軍拡', deployment.theatre)
      if (
        dependence >= 0.4 &&
        f.tradeWindow?.length === 12 &&
        threat.reasons.some((r) => r.kind === 'supply' && r.points >= 10)
      )
        invite('輸入依存', home.bodyId)
    }
  }
  for (const { purpose, target, region, ids } of invitations.values()) {
    if (ids.length < 2) continue
    const ratify =
      purpose === '軍拡' &&
      ids.every(
        (id) =>
          (w.relations[relationKey(id, target)] ?? 0) <= -30 &&
          ids.every((other) => (w.relations[relationKey(id, other)] ?? 0) >= 0),
      )
    organize(w, purpose, region, target, ids, w.day, ratify)
  }
}
