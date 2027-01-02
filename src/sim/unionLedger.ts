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
  { since: number; until: number; pairs: Set<string> }
>()
export function unionFreeTrade(unions: Union[], day: number, key: string) {
  const schedule = schedules.get(unions)
  if (schedule && schedule.since <= day && day < schedule.until)
    return schedule.pairs.has(key)
  const pairs = new Set<string>()
  let until = Infinity
  for (const union of unions) {
    for (const c of union.clauses) {
      if (c.name !== '関税撤廃' || c.scope.kind !== 'all' || c.items) continue
      if (c.since > day) until = Math.min(until, c.since)
      if (c.until !== undefined && c.until > day)
        until = Math.min(until, c.until)
      for (const member of union.members) {
        if (member.since > day) until = Math.min(until, member.since)
        if (member.until !== undefined && member.until > day)
          until = Math.min(until, member.until)
      }
      const parties = eligibleParties(union, c, day)
      for (let i = 0; i < parties.length; i++)
        for (let j = 0; j < i; j++)
          pairs.add(relationKey(parties[i], parties[j]))
    }
  }
  schedules.set(unions, { since: day, until, pairs })
  return pairs.has(key)
}
