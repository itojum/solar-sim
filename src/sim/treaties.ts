import {
  customsGroup,
  unionFreeTrade,
  updateUnionProtection,
} from './unionLedger'
import { record, relationKey } from './core'
import { products } from './products'
import { packTrade } from './tradeRows'
import { tradeProfiles, type TradeProfile } from './tradeProfile'
import type { World, Faction } from './types'

type Basket = Float64Array
type Side = {
  benefit: number
  balance: number
  stress: number
  share: number
  protected: number[]
  preferred: number[]
}
export const tiers = [
  '通常通商',
  '優遇貿易協定',
  '自由貿易協定',
  '関税同盟',
] as const
export type Treaty = {
  level: number
  since: number
  reason: string
  periods: number
  sides: Record<string, Side>
  commercial?: boolean
  qualifiedSince?: number
  restraint?: number
  waitUntil: number
}
function sum(a: Basket) {
  let total = 0
  for (let i = 0; i < a.length; i++) total += a[i]
  return total
}
function position(
  f: Faction,
  profile: TradeProfile,
  other: TradeProfile,
  imports: Basket,
  exports: Basket,
  turnover: number,
  previous?: Side,
): Side {
  const bought = sum(imports),
    sold = sum(exports),
    volume = bought + sold
  const balance = sold - bought
  const share = volume / Math.max(turnover, 1e-12)
  const gdp = f.duties?.gdp ?? 0
  const deficit = Math.max(0, -balance) / Math.max(volume, 1e-12)
  const stressed =
    deficit > 0.24 &&
    -balance > Math.max(0, gdp) * 0.005 &&
    (f.duties?.balance ?? 0) < 0
  const stress = stressed
    ? (previous?.stress ?? 0) + 1
    : Math.max(0, (previous?.stress ?? 0) - 1)
  let relief = 0,
    exposure = 0,
    access = 0
  const preferred: number[] = [],
    protectedItems: number[] = []
  const priority: number[] = []
  for (let i = 0; i < profile.need.length; i++) {
    const incoming = imports[i]
    const need = profile.need[i],
      advantage = profile.competitive[i]
    const shield =
      profile.protect[i] || (stress >= 4 && advantage > 0.45 && need < 0.5)
    if (shield) protectedItems.push(i)
    else if (incoming > 0 && (need > 0.2 || other.competitive[i] > advantage))
      priority.push(i)
    relief += incoming * need
    if (shield) exposure += incoming
    access += (exports[i] * (advantage + other.need[i])) / 2
  }
  // Narrow preferences to proven suppliers of goods with the largest domestic benefit.
  priority.sort(
    (i, j) =>
      imports[j] * (0.2 + profile.need[j]) -
        imports[i] * (0.2 + profile.need[i]) || i - j,
  )
  preferred.push(...priority.slice(0, 6))
  const scale = Math.max(volume, 1e-12)
  const benefit = Math.round(
    20 +
      f.values.trade * 0.27 -
      f.values.autonomy * 0.12 +
      (36 * (access + relief)) / scale +
      15 * share -
      (30 * exposure) / scale -
      35 * profile.unemployment -
      24 * deficit -
      3 * Math.min(6, stress),
  )
  return {
    benefit,
    balance,
    share,
    stress,
    protected: protectedItems,
    preferred,
  }
}

// Compute both reservation decisions on the same closing, without random draws.
export function negotiate(
  w: World,
  members: Faction[],
  profiles = tradeProfiles(w),
) {
  if (w.treatyDay === w.day) return
  w.treatyDay = w.day
  if (w.unionLedger) updateUnionProtection(w.unionLedger, profiles)
  const flows: Record<string, Record<string, Basket>> = {},
    totals: Record<string, { value: number }> = {}
  const coverage: Record<string, number> = {}
  const nothing: Basket = new Float64Array(products.length)
  const keys = new Set(Object.keys(w.treaties ?? {}))
  for (const f of members) {
    f.customsPartner = undefined
    const buyers: Record<string, Basket> = {}
    const own = (totals[f.id] ??= { value: 0 })
    flows[f.id] = buyers
    coverage[f.id] = 0
    for (const row of f.tradeWindow ?? []) {
      if (!row.suppliers) continue
      coverage[f.id]++
      const { partners, ends, items, values } = packTrade(row.suppliers)
      for (let j = 0, k = 0; j < partners.length; j++) {
        const seller = partners[j]
        let basket = buyers[seller]
        if (!basket) {
          basket = buyers[seller] = new Float64Array(products.length)
          keys.add(relationKey(seller, f.id))
        }
        const other = (totals[seller] ??= { value: 0 })
        // Add one entry at a time to both turnovers, in ledger order, so
        // the rounding does not depend on this layout.
        for (; k < ends[j]; k++) {
          const value = values[k]
          basket[items[k]] += value
          own.value += value
          other.value += value
        }
      }
    }
  }
  const previous = w.treaties ?? {},
    next: Record<string, Treaty> = {}
  const candidates: string[] = []
  for (const key of keys) {
    const [x, y] = key.split('|'),
      a = w.factions[x],
      b = w.factions[y]
    if (
      !a ||
      !b ||
      a.mergedInto ||
      b.mergedInto ||
      !profiles[x] ||
      !profiles[y]
    )
      continue
    const left = flows[x]?.[y] ?? nothing,
      right = flows[y]?.[x] ?? nothing
    const old = previous[key],
      level = old?.level ?? 0
    const volume = sum(left) + sum(right)
    if (!volume && !level && (old?.waitUntil ?? 0) <= w.day) continue
    const A = position(
      a,
      profiles[x],
      profiles[y],
      left,
      right,
      totals[x]?.value ?? 0,
      old?.sides[x],
    )
    const B = position(
      b,
      profiles[y],
      profiles[x],
      right,
      left,
      totals[y]?.value ?? 0,
      old?.sides[y],
    )
    const trust = w.relations[key] ?? -100
    const periods = Math.min(coverage[x], coverage[y])
    const age = w.day - (old?.since ?? w.day)
    const stress = Math.max(A.stress, B.stress),
      benefit = Math.min(A.benefit, B.benefit)
    const integration = Math.min(A.share, B.share)
    // A small isolated market can have one partner but negligible trade.
    const exposure =
      volume / Math.max(1e-12, a.duties?.gdp ?? 0, b.duties?.gdp ?? 0)
    const mutual = Math.min(sum(left), sum(right)) / Math.max(volume, 1e-12)
    // The trade window covers twelve monthly closings. Estimate net gains on
    // the two baskets after domestic protection, before any double discount.
    const commercial =
      !!w.unionLedger &&
      !a.overlordId &&
      !b.overlordId &&
      periods === 12 &&
      integration >= 0.05 &&
      benefit > 25 &&
      stress < 4 &&
      A.preferred.length > 0 &&
      B.preferred.length > 0 &&
      trust >= -15 &&
      (w.incidents?.suspendedUntil[key] ?? 0) <= w.day &&
      !unionFreeTrade(w.unionLedger.unions, w.day, key)
    const qualifiedSince =
      commercial && integration >= 0.1
        ? (old?.qualifiedSince ?? w.day)
        : undefined
    let desired = level,
      reason = '双方の合意を維持',
      waitUntil = old?.waitUntil ?? 0
    if (a.overlordId === y || b.overlordId === x) {
      desired = 0
      reason = '宗主国・属国間の免税'
    } else if (
      (!commercial && trust < 15) ||
      w.wars.some((r) => relationKey(r.attacker, r.defender) === key)
    ) {
      desired = 0
      reason = '外交関係の悪化'
    } else if (!volume) {
      desired = 0
      reason = '取引の途絶'
    } else if (stress >= 8) {
      desired = 0
      reason = '貿易赤字の長期化'
    } else if (level && stress >= 4) {
      desired = Math.min(1, level)
      reason = '赤字継続で優遇品目を再交渉'
    } else if (level && ((!commercial && trust < 35) || benefit < 10)) {
      desired = 0
      reason = '信頼または経済的利益の低下'
    } else if (
      level >= 2 &&
      !commercial &&
      (trust < 60 || benefit < 26 || mutual < 0.08)
    ) {
      desired = 1
      reason = '国内産業保護のため再交渉'
    } else if (
      level === 3 &&
      (trust < 80 ||
        integration < 0.19 ||
        benefit < 37 ||
        a.overlordId ||
        b.overlordId)
    ) {
      desired = 2
      reason = '経済統合度または信頼の低下'
    } else if (!level) {
      reason =
        periods < 6
          ? '取引実績を集計中'
          : w.day < waitUntil
            ? '離脱後の再交渉待ち'
            : commercial
              ? '相互の取引実績と純益'
              : trust < 45
                ? '政治的信頼が不足'
                : benefit < 25 || stress >= 4
                  ? '双方の経済的利益が不足'
                  : !A.preferred.length || !B.preferred.length
                    ? '相互に優遇できる品目が不足'
                    : '双方に輸出機会と調達利益'
      if (
        periods >= 6 &&
        w.day >= waitUntil &&
        (commercial || trust >= 45) &&
        benefit >= 25 &&
        stress < 4 &&
        A.preferred.length &&
        B.preferred.length
      )
        desired = 1
    } else if (
      level === 1 &&
      age >= 720 &&
      periods === 12 &&
      ((qualifiedSince !== undefined && w.day - qualifiedSince >= 720) ||
        (trust >= 70 &&
          benefit >= 41 &&
          integration >= 0.1 &&
          mutual >= 0.24 &&
          stress === 0))
    ) {
      desired = 2
      reason = '相互の市場開放で双方に利益'
    } else if (
      level === 2 &&
      age >= 1440 &&
      trust >= 90 &&
      benefit >= 48 &&
      integration >= 0.3 &&
      exposure >= 0.02 &&
      mutual >= 0.35 &&
      !stress &&
      !a.overlordId &&
      !b.overlordId
    ) {
      desired = 3
      reason = '相互依存と政治的信頼が高水準'
    }
    if (desired < level) waitUntil = w.day + 720
    next[key] = {
      level: desired,
      since: old?.since ?? w.day,
      reason,
      periods,
      ...(commercial && { commercial, qualifiedSince }),
      // Losing an established, two-way supplier is costly. A one-off sale,
      // a captive market or an unmeasured economy offers little protection.
      restraint:
        periods >= 6 && (a.duties?.gdp ?? 0) > 0 && (b.duties?.gdp ?? 0) > 0
          ? 0.3 * Math.min(1, exposure / 0.03, mutual / 0.2, integration / 0.15)
          : 0,
      sides: { [x]: A, [y]: B },
      waitUntil,
    }
    if (desired === 3) candidates.push(key)
  }
  // Retain established unions first. Each state may share a tariff schedule with one partner.
  const weight = (key: string) =>
    (previous[key]?.level === 3 ? 2 : 0) +
    Math.min(...Object.values(next[key].sides).map((s) => s.share))
  candidates.sort(
    (a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0),
  )
  for (const key of candidates) {
    const [x, y] = key.split('|'),
      a = w.factions[x],
      b = w.factions[y]
    if (
      a.customsPartner ||
      b.customsPartner ||
      customsGroup(w, x) ||
      customsGroup(w, y)
    ) {
      next[key].level = 2
      next[key].reason = '別の関税同盟に加盟中'
    } else {
      a.customsPartner = y
      b.customsPartner = x
    }
  }
  for (const [key, t] of Object.entries(next)) {
    const [x, y] = key.split('|'),
      a = w.factions[x],
      b = w.factions[y]
    const old = previous[key],
      level = old?.level ?? 0
    if (t.level < 3 && t.level && (a.customsPartner || b.customsPartner)) {
      t.level = 0
      t.reason = '関税同盟の共通対外関税を適用'
    }
    const reopening =
      t.level === 1 &&
      level === 1 &&
      Math.max(...Object.values(t.sides).map((s) => s.stress)) === 4
    if (t.level !== level || reopening) {
      t.since = w.day
      announce(w, a, b, level, t)
    }
  }
  w.treaties = next
}

function announce(w: World, a: Faction, b: Faction, level: number, t: Treaty) {
  const event = !t.level
    ? tiers[level] + 'から離脱'
    : level === 0
      ? tiers[t.level] + 'を締結'
      : tiers[level] + 'を再交渉し' + tiers[t.level] + 'を適用'
  record(
    w,
    'diplomacy',
    a.name + 'と' + b.name + 'が' + event + '（' + t.reason + '）',
    [a.id, b.id],
    w.bases[a.capitalId]?.bodyId,
  )
}
