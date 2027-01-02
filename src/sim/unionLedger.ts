import { relationKey } from './core'
import type { World } from './types'
import { tradeProfiles, type TradeProfile } from './tradeProfile'
import {
  createEarthUnions,
  eligibleParties,
  validateUnions,
  type Union,
} from './unions'

export type UnionLedger = {
  homelands?: Record<string, import('../data/earthCountries').EarthArea[]>
  politics?: import('./unionPolitics').CouncilBook
  mediations?: import('./armistice').Mediation[]
  unions: Union[]
  // 直近の通商審査時点の輸入国別の保護品目。途中読込でも更新しない。
  protected: Record<string, boolean[]>
}

export function updateUnionProtection(
  ledger: UnionLedger,
  profiles: Record<string, TradeProfile>,
) {
  const protection: UnionLedger['protected'] = {}
  for (const id in profiles) protection[id] = [...profiles[id].protect]
  ledger.protected = protection
}

export function openUnionLedger(w: World) {
  const ids = new Map<string, string>()
  for (const f of Object.values(w.factions))
    if (f.countryId) ids.set(f.countryId, f.id)
  const unions = createEarthUnions(ids, w.day)
  validateUnions(unions, w.day)
  const ledger = { unions, protected: {} }
  updateUnionProtection(ledger, tradeProfiles(w))
  w.unionLedger = ledger
}

// 台帳がない旧セーブには新しい関税優遇を遡及しない。
export function restoreUnionLedger(w: World) {
  const ledger = w.unionLedger
  if (!ledger) return
  validateUnions(ledger.unions, w.day)
  for (const union of ledger.unions)
    for (const m of union.members)
      if (!w.factions[m.country])
        throw new Error('加盟国が存在しません ' + m.country)
}

// 初期協定の全領域・輸入国別保護品目型だけを集計する。改定・加盟変更時は
// unions 配列を差し替える。満了日を跨いだ場合も国ペアを再評価する。
const schedules = new WeakMap<
  Union[],
  {
    since: number
    until: number
    pairs: Set<string>
    movement: Set<string>
    labs: Set<string>
    customs: Map<string, string[]>
  }
>()
function scheduleAt(unions: Union[], day: number) {
  const schedule = schedules.get(unions)
  if (schedule && schedule.since <= day && day < schedule.until) return schedule
  const pairs = new Set<string>()
  const movement = new Set<string>()
  const labs = new Set<string>()
  const customs = new Map<string, string[]>()
  let until = Infinity
  for (const union of unions) {
    for (const c of union.clauses) {
      if (
        (c.name !== '関税撤廃' &&
          c.name !== '共通対外税率' &&
          c.name !== '就労・居住の自由' &&
          c.name !== '共同研究所') ||
        c.scope.kind !== 'all' ||
        c.items
      )
        continue
      if (c.since > day) until = Math.min(until, c.since)
      if (c.until !== undefined && c.until > day)
        until = Math.min(until, c.until)
      for (const member of union.members) {
        if (member.since > day) until = Math.min(until, member.since)
        if (member.until !== undefined && member.until > day)
          until = Math.min(until, member.until)
      }
      const parties = eligibleParties(union, c, day)
      if (c.name === '共通対外税率') {
        for (const id of parties) customs.set(id, parties)
        continue
      }
      const granted =
        c.name === '就労・居住の自由'
          ? movement
          : c.name === '共同研究所'
            ? labs
            : pairs
      for (let i = 0; i < parties.length; i++)
        for (let j = 0; j < i; j++)
          granted.add(relationKey(parties[i], parties[j]))
    }
  }
  const current = { since: day, until, pairs, customs, movement, labs }
  schedules.set(unions, current)
  return current
}

export function unionFreeTrade(unions: Union[], day: number, key: string) {
  return scheduleAt(unions, day).pairs.has(key)
}

export function customsGroup(w: World, id: string) {
  if (w.unionLedger)
    return scheduleAt(w.unionLedger.unions, w.day).customs.get(id)
}

export function sharedRight(w: World, key: string, right: 'movement' | 'labs') {
  return (
    !!w.unionLedger && scheduleAt(w.unionLedger.unions, w.day)[right].has(key)
  )
}
