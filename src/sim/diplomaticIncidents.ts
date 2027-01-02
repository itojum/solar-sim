import { relationKey, YEAR } from './core'
import type { World } from './types'

// 直近12期の対外貿易額は同じ通貨・期間で集計済みの値を渡す。
export interface InterestFacts {
  capital?: boolean
  inhabited?: boolean
  unoccupiedBase?: boolean
  subjectSettlement?: boolean
  jointDefence?: boolean
  approvedColony?: boolean
  trade?: { regional: number; total: number }
}

const interestPoints = {
  capital: 100,
  inhabited: 100,
  unoccupiedBase: 80,
  subjectSettlement: 70,
  jointDefence: 70,
  trade: 50,
  approvedColony: 30,
  guarantee: 70,
}

type Reason = keyof typeof interestPoints
interface Interest {
  score: number
  reasons: Reason[]
}

// 逆引きは保存しない。変更時には当該国・地域の全根拠を再評価する。
export type InterestIndex = Map<string, Map<string, Interest>>

export function updateInterest(
  index: InterestIndex,
  region: string,
  country: string,
  facts: InterestFacts,
) {
  const reasons: Reason[] = []
  if (facts.capital) reasons.push('capital')
  if (facts.inhabited) reasons.push('inhabited')
  if (facts.unoccupiedBase) reasons.push('unoccupiedBase')
  if (facts.subjectSettlement) reasons.push('subjectSettlement')
  if (facts.jointDefence) reasons.push('jointDefence')
  const trade = facts.trade
  if (trade && trade.total > 0 && trade.regional / trade.total >= 0.1)
    reasons.push('trade')
  if (facts.approvedColony) reasons.push('approvedColony')

  const countries = index.get(region)
  if (!reasons.length) {
    countries?.delete(country)
    if (!countries?.size) index.delete(region)
    return
  }
  const entries = countries ?? new Map<string, Interest>()
  const score = Math.max(...reasons.map((reason) => interestPoints[reason]))
  entries.set(country, { score, reasons })
  if (!countries) index.set(region, entries)
}

export interface IncidentLedger {
  infamy: Record<string, { day: number; value: number }>
  processed: Record<string, true>
}

export function infamyAt(ledger: IncidentLedger, country: string, day: number) {
  const entry = ledger.infamy[country]
  if (!entry) return 0
  if (day < entry.day) throw new RangeError('悪名の更新日より前の日付です')
  return entry.value * 2 ** (-(day - entry.day) / (10 * YEAR))
}

// 意図・免責・猶予期間・適用域は呼び出し側で審査し、確定した違反を
// 組織横断で一つの行為にまとめる。正当な防衛参加などは空配列。
export type Violation =
  | { kind: 'default'; obligation: string }
  | { kind: 'localWar' | 'totalWar'; war: string }
  | { kind: 'ceasefire'; agreement: string; theatre: string }
  | { kind: 'nonAggression' | 'neutrality' | 'protectedMission' }

export interface DiplomaticIncident {
  actionId: string
  day: number
  actor: string
  victim: string
  regions: readonly string[]
  guarantors: readonly string[]
  clauses: readonly string[]
  violations: readonly Violation[]
}

// 同一戦争の局地戦から全面戦争への拡大は差額のみ。
// 最大点以外の違反も処理済みにし、次の攻撃で再加点しない。
function assess(ledger: IncidentLedger, incident: DiplomaticIncident) {
  let points = 0
  const keys = new Set<string>()
  for (const v of incident.violations) {
    switch (v.kind) {
      case 'localWar':
      case 'totalWar': {
        const local = 'local:' + v.war
        const total = 'total:' + v.war
        if (ledger.processed[total]) break
        if (v.kind === 'totalWar') {
          points = Math.max(points, ledger.processed[local] ? 15 : 25)
          keys.add(total)
        } else if (!ledger.processed[local]) {
          points = Math.max(points, 10)
          keys.add(local)
        }
        break
      }
      case 'default': {
        const key = 'default:' + v.obligation
        if (!ledger.processed[key]) points = Math.max(points, 5)
        keys.add(key)
        break
      }
      case 'ceasefire': {
        const key = 'ceasefire:' + JSON.stringify([v.agreement, v.theatre])
        if (!ledger.processed[key]) points = Math.max(points, 30)
        keys.add(key)
        break
      }
      case 'nonAggression':
        points = Math.max(points, 25)
        break
      case 'neutrality':
        points = Math.max(points, 20)
        break
      case 'protectedMission':
        points = Math.max(points, 35)
        break
    }
  }
  return { points, keys }
}

interface Reaction {
  country: string
  interest: number
  grounds: { region: string; reasons: Reason[] }[]
  guaranteed: boolean
  before: number
  after: number
}

// 拠点移転・条約失効より先に呼ぶ。地球軌道は earth に登録し、
// 地球全体の事件だけ地上地域を展開する。対象外の国は参照しない。
export function applyDiplomaticIncident(
  ledger: IncidentLedger,
  relations: World['relations'],
  index: InterestIndex,
  earthRegions: readonly string[],
  incident: DiplomaticIncident,
) {
  const { actionId, actor, victim, day } = incident
  const action = 'action:' + actionId
  if (ledger.processed[action]) return
  if (actor === victim) throw new Error('行為国と被害国が同一です')
  const before = infamyAt(ledger, actor, day)
  const { points, keys } = assess(ledger, incident)
  ledger.processed[action] = true
  for (const key of keys) ledger.processed[key] = true
  if (!points) return

  const reactions = new Map<string, Reaction>()
  function reaction(country: string) {
    const existing = reactions.get(country)
    if (existing) return existing
    const value = relations[relationKey(actor, country)] ?? 0
    const entry: Reaction = {
      country,
      interest: 0,
      grounds: [],
      guaranteed: false,
      before: value,
      after: value,
    }
    reactions.set(country, entry)
    return entry
  }
  reaction(victim)
  const regions = new Set(incident.regions)
  if (regions.has('earth'))
    for (const region of earthRegions) regions.add(region)
  for (const region of regions) {
    const countries = index.get(region)
    if (!countries) continue
    for (const [country, { score, reasons }] of countries) {
      if (country === actor) continue
      const entry = reaction(country)
      entry.interest = Math.max(entry.interest, score)
      entry.grounds.push({ region, reasons: [...reasons] })
    }
  }
  for (const country of incident.guarantors) {
    if (country === actor) continue
    const entry = reaction(country)
    entry.guaranteed = true
    entry.interest = Math.max(entry.interest, interestPoints.guarantee)
  }
  ledger.infamy[actor] = { day, value: before + points }
  for (const entry of reactions.values()) {
    const penalty =
      entry.country === victim ? 3 * points : (points * entry.interest) / 100
    entry.after = Math.max(-100, entry.before - penalty)
    relations[relationKey(actor, entry.country)] = entry.after
  }
  // 事件の記録は索引の更新や入力配列の再利用から切り離す。
  return {
    ...incident,
    regions: [...incident.regions],
    guarantors: [...incident.guarantors],
    clauses: [...incident.clauses],
    violations: incident.violations.map((v) => ({ ...v })),
    points,
    before,
    after: before + points,
    reactions: [...reactions.values()],
  }
}
