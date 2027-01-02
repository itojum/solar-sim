import { record, relationKey } from './core'
import {
  applyDiplomaticIncident,
  infamyAt,
  type IncidentLedger,
  type Violation,
} from './diplomaticIncidents'
import {
  areaOf,
  earthRegions,
  interestRegions,
  regionOfSite,
} from './interestRegions'
import { covers, eligibleParties, type Location } from './unions'
import type { War, World } from './types'

type Report = NonNullable<ReturnType<typeof applyDiplomaticIncident>>
type Ballot = Pick<
  Report,
  'actor' | 'victim' | 'points' | 'after' | 'reactions'
>
type Review = {
  day: number
  union: string
  shipId: string
  site: Location
  ballot: Ballot
}
export interface WarIncidents extends IncidentLedger {
  recent: (Report & { votes: Vote[] })[]
  reviews: Review[]
  suspendedUntil: Record<string, number>
}

export function restoreIncidents(w: World) {
  if (w.scenario === 'countries')
    w.incidents ??= {
      infamy: {},
      processed: {},
      recent: [],
      suspendedUntil: {},
      reviews: [],
    }
}

type Vote = { union: string; yes: number; total: number; adopted: boolean }

// 拠出実績はまだないため規約に従い等分。GDPは直近の年換算値。
// 投票時点の非当事国に限って各シェアを正規化する。
function vote(
  w: World,
  report: Ballot,
  union: string,
  parties: string[],
  populations: Record<string, number>,
): Vote {
  const { actor, victim } = report
  const voters = parties.filter(
    (id) => id !== actor && id !== victim && !w.factions[id].mergedInto,
  )
  const gdp = (id: string) => Math.max(0, w.factions[id].accounts?.gdp ?? 0)
  const output = voters.reduce((sum, id) => sum + gdp(id), 0)
  const population = voters.reduce((sum, id) => sum + (populations[id] ?? 0), 0)
  const reactions = new Map(report.reactions.map((r) => [r.country, r]))
  let yes = 0,
    total = 0
  for (const id of voters) {
    const weight =
      40 * (output ? gdp(id) / output : 1 / voters.length) +
      30 *
        (population ? (populations[id] ?? 0) / population : 1 / voters.length) +
      30 / voters.length
    const trade = w.factions[id].bilateral ?? {}
    const amount = Object.values(trade).reduce((a, b) => a + b, 0)
    const dependence = amount ? (100 * (trade[actor] ?? 0)) / amount : 0
    const r = reactions.get(id)
    const score =
      report.points +
      0.2 * Math.min(100, report.after) +
      0.2 * (r?.interest ?? 0) +
      (r?.guaranteed ? 15 : 0) +
      ((w.relations[relationKey(id, victim)] ?? 0) >= 50 ? 10 : 0) -
      Math.min(30, dependence)
    total += weight
    if (score >= 50) yes += weight
  }
  const adopted = yes > total / 2
  if (adopted)
    for (const id of voters) {
      const key = relationKey(actor, id)
      const stops = w.incidents!.suspendedUntil
      stops[key] = Math.max(stops[key] ?? 0, w.day + 360)
    }
  return { union, yes, total, adopted }
}

// 既存の遠征は一拠点を対象とする局地戦。出航を却下した命令は記録しない。
export function recordWarIncident(w: World, war: War, crossing?: string) {
  const ledger = w.incidents
  if (!ledger) return
  const target = w.bases[war.targetId]
  const region = regionOfSite(target)
  const site = {
    body: target.bodyId,
    orbit: target.kind === 'station',
    area: areaOf(target),
    memberHomeland:
      target.kind === 'city' &&
      !!target.cityId?.startsWith(w.factions[war.defender].countryId + '-'),
  }
  const actionId = crossing ?? 'expedition:' + war.started + ':' + war.shipId
  if (ledger.processed['action:' + actionId]) return
  const violations: Violation[] = crossing ? [{kind:'neutrality'}] : [{ kind: 'localWar', war: actionId }]
  const guarantors = new Set<string>()
  const clauses: string[] = []
  const councils = new Map<string, string[]>()
  for (const u of w.unionLedger?.unions ?? [])
    for (const c of u.clauses) {
      if (!covers(c.scope, site)) continue
      const parties = eligibleParties(u, c, w.day)
      if (!parties.includes(war.defender)) continue
      const internal = parties.includes(war.attacker)
      if (
        (c.name === '独立・中立保証' && c.targets?.includes(war.defender)) ||
        (c.name === '対象国と戦域を限る共同参戦' &&
          c.targets?.includes(war.attacker))
      ) {
        for (const id of parties)
          if (
            id !== war.defender &&
            id !== war.attacker &&
            !w.factions[id].mergedInto
          )
            guarantors.add(id)
      } else if (!internal) continue
      else if (c.name === '停戦')
        violations.push({
          kind: 'ceasefire',
          agreement: u.id + ':' + c.since,
          theatre: region,
        })
      else if (c.name === '不可侵') violations.push({ kind: 'nonAggression' })
      else if (c.name === '制裁協議') councils.set(u.id, parties)
      else continue
      clauses.push(u.id + '・' + c.name)
    }
  const report = applyDiplomaticIncident(
    ledger,
    w.relations,
    interestRegions(w),
    earthRegions,
    {
      actionId,
      actor: war.attacker,
      victim: war.defender,
      day: war.started,
      regions: [region],
      clauses,
      guarantors: [...guarantors],
      violations,
    },
  )
  if (!report) return
  const populations = currentPopulation(w)
  const votes = Array.from(councils, ([id, parties]) =>
    vote(w, report, id, parties, populations),
  )
  for (const v of votes)
    if (v.adopted) {
      const { actor, victim, points, after, reactions } = report
      ledger.reviews.push({
        day: w.day + 360,
        union: v.union,
        site,
        shipId: war.shipId,
        ballot: { actor, victim, points, after, reactions },
      })
    }
  ledger.recent.push({ ...report, votes })
  if (ledger.recent.length > 32) ledger.recent.shift()
  const adopted = votes.filter((v) => v.adopted).map((v) => v.union)
  record(
    w,
    'diplomacy',
    w.factions[war.attacker].name +
      'の悪名が' +
      report.points +
      '上昇（' +
      target.name +
      (crossing ? 'の中立侵害）' : 'への先制攻撃）') +
      (adopted.length
        ? '。' + adopted.join('・') + 'が通商優遇を360日間停止'
        : ''),
    [war.attacker, war.defender],
    target.bodyId,
  )
}

function currentPopulation(w: World) {
  const populations: Record<string, number> = {}
  for (const b of Object.values(w.bases))
    if (b.status !== 'abandoned')
      populations[b.ownerId] = (populations[b.ownerId] ?? 0) + b.population
  return populations
}

// 12期経過後、同じ遠征が継続し、同じ戦域で審議可能な場合だけ再採決。
// 関心と保証は事件当時、悪名・票の重み・貿易は再審査日の値を使う。
export function reviewSuspensions(w: World) {
  const ledger = w.incidents
  if (!ledger || !ledger.reviews.length || ledger.reviews[0].day > w.day) return
  for (const key in ledger.suspendedUntil)
    if (ledger.suspendedUntil[key] <= w.day) delete ledger.suspendedUntil[key]
  while (ledger.reviews.length && ledger.reviews[0].day <= w.day) {
    const review = ledger.reviews.shift()!
    const { actor, victim } = review.ballot
    if (
      !w.wars.some(
        (war) =>
          war.shipId === review.shipId &&
          war.attacker === actor &&
          war.defender === victim,
      )
    )
      continue
    const union = w.unionLedger?.unions.find((u) => u.id === review.union)
    if (!union) continue
    for (const c of union.clauses) {
      if (c.name !== '制裁協議' || !covers(c.scope, review.site)) continue
      const parties = eligibleParties(union, c, w.day)
      if (!parties.includes(actor) || !parties.includes(victim)) continue
      const result = vote(
        w,
        { ...review.ballot, after: infamyAt(ledger, actor, w.day) },
        union.id,
        parties,
        currentPopulation(w),
      )
      if (result.adopted) ledger.reviews.push({ ...review, day: w.day + 360 })
      record(
        w,
        'diplomacy',
        union.id +
          'が' +
          w.factions[actor].name +
          'への通商優遇停止を' +
          (result.adopted ? '360日延長' : '解除'),
        [actor, victim],
      )
      break
    }
  }
}
