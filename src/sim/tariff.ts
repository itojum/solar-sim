import type { TariffPlan, TariffTables } from './monthlyTariff'
import { marketAccess } from './tradeAccess'
import { negotiate, tiers } from './treaties'
import {
  reviewSafeguards,
  safeguard,
  expireSafeguards,
  reviewDelay,
} from './safeguard'
import { engine } from '../wasm/engine'
import { quarter, hearings } from './policyMonth'
import { assessDuties, nationalCapacity } from './dutyPolicy'
import { relationKey, record, START_DAY } from './core'
import type { World, Faction } from './types'
export const policies = [
  '自由貿易',
  '輸出主導',
  '産業保護',
  '自給優先',
  '軍事経済',
  '資源輸出',
] as const
export type Policy = (typeof policies)[number]
export function stance(f: Faction): Policy {
  const v = f.values
  if (v.trade >= 77) return '自由貿易'
  if (v.military >= 76) return '軍事経済'
  if (v.autonomy >= 75) return '自給優先'
  if (v.expansion >= 70) return '資源輸出'
  return v.trade >= 50 ? '輸出主導' : '産業保護'
}
const baseRates: Record<Policy, number> = {
  自由貿易: 0.03,
  輸出主導: 0.08,
  産業保護: 0.19,
  自給優先: 0.27,
  軍事経済: 0.16,
  資源輸出: 0.1,
}
export function regime(
  w: World,
  seller: string,
  buyer: string,
  key = relationKey(seller, buyer),
) {
  const access = marketAccess(w, seller, buyer, key)
  if (access !== '通常通商') return access
  // Suspend preferences immediately, even before the next treaty review.
  if ((w.relations[key] ?? 0) < 15) return '通常通商'
  const f = w.factions[buyer]
  if (f.customsPartner === seller && tariffPartner(w, f)) return '関税同盟'
  const level = w.treaties?.[key]?.level ?? 0
  return level === 3 ? '通常通商' : tiers[level]
}
function concession(
  w: World,
  key: string,
  buyer: string,
  item: number,
  status: string,
) {
  if (status === '通常通商') return 1
  const side = w.treaties?.[key]?.sides[buyer]
  if (status === '自由貿易協定' && side && !side.protected.includes(item))
    return 0
  if (status === '優遇貿易協定' && side?.preferred.includes(item)) return 0.5
  return 1
}
export function emergencyDuty(w: World, f: Faction, item: number) {
  return emergencyRate(w, f, item, tariffPartner(w, f))
}
function emergencyRate(w: World, f: Faction, item: number, partner?: Faction) {
  const local = safeguard(w, f, item)
  const shared = partner && safeguard(w, partner, item)
  return shared && shared.rate > (local?.rate ?? 0) ? shared : local
}
// The monthly auction and the following export survey share one diplomatic
// snapshot. Seller -> buyer is directional even when both use the same treaty.
type Schedule = {
  key: string
  status: string
  trust: number
  rates: number[] | Float64Array
  controls?: Float64Array
  treaty?: TariffTables
}
type Importer = {
  sellers: Map<string, Schedule>
  ordinary: number[][]
  tables?: TariffTables
}
type Auction = {
  world: World
  importers: Map<string, Importer>
  rates?: ReturnType<TariffPlan['consume']>
}
let auction: Auction | undefined
export function withTariffBook(w: World, run: () => void, plan?: TariffPlan) {
  const previous = auction
  auction = { world: w, importers: new Map(), rates: plan?.consume(w) }
  try {
    run()
  } finally {
    auction = previous
  }
}

function controlTier(trust: number) {
  return trust < 15 ? 0 : trust < 45 ? 1 : 2
}

// Same choice of legal controls at contract preparation and auction time.
// Preferential agreements change duties, never the list of permitted goods.
function controlBand(status: string, tier: number) {
  return status === '全面禁輸' ? 1 : status === '経済制裁' ? 2
    : status === '国内' || status === '宗主国・属国' || status === '関税同盟'
      ? 0 : 3 + tier
}

export function agreementBand(w: World, seller: string, buyer: string) {
  if (seller === buyer) return 0
  const key = relationKey(seller, buyer)
  return controlBand(regime(w, seller, buyer, key), controlTier(w.relations[key] ?? 0))
}

function schedule(
  w: World, session: Auction, seller: string, buyer: string,
) {
  let book = session.importers.get(buyer)
  if (!book) {
    book = { sellers: new Map(), ordinary: [], tables: session.rates?.(buyer) }
    session.importers.set(buyer, book)
  }
  let row = book.sellers.get(seller)
  if (!row) {
    const key = relationKey(seller, buyer)
    const status = regime(w, seller, buyer, key)
    const trust = w.relations[key] ?? 0
    // Ordinary sellers share both duty and admissibility only within
    // the same export-control tier. Preferential rates remain bilateral.
    const tier = controlTier(trust)
    const tables = book.tables
    const band = controlBand(status, tier)
    const controls = !tables ? undefined
      : band === 0 ? tables.exempt : band === 1 ? tables.embargo
      : band === 2 ? tables.sanctions : tables.ordinary[band - 3]
    // Treaty exceptions are directional. Resolve only the items requested
    // and never write a concession into a shared national table.
    const treaty = status === '優遇貿易協定' || status === '自由貿易協定' ? tables : undefined
    const rates = treaty ? [] : controls ?? (status === '通常通商' ? (book.ordinary[tier] ??= []) : [])
    row = { key, status, trust, rates, controls, treaty }
    book.sellers.set(seller, row)
  }
  return row
}

// Agreements and scheduled routes need only the legal status of the
// goods. Duty adjustments, concessions and safeguards cannot ban a sale.
function restriction(status: string, trust: number, item: number) {
  if (status === '国内' || status === '宗主国・属国' || status === '関税同盟')
    return 0
  if (status === '全面禁輸') return Infinity
  const tier = controlTier(trust)
  if (tier < 2 && (item >= 37 || item === 13)) return Infinity
  if (tier === 0 && isStrategic(item)) return Infinity
  if (status === '経済制裁') return 0.65
}

export function tariffAllowed(
  w: World, seller: string, buyer: string, items: number | readonly number[],
) {
  if (seller === buyer) return true
  let status: string, trust: number, controls: Float64Array | undefined
  if (auction?.world === w) {
    const row = schedule(w, auction, seller, buyer)
    controls = row.controls
    status = row.status
    trust = row.trust
  } else {
    const key = relationKey(seller, buyer)
    status = regime(w, seller, buyer, key)
    trust = w.relations[key] ?? 0
  }
  if (typeof items === 'number')
    return (controls?.[items] ?? restriction(status, trust, items)) !== Infinity
  for (const item of items)
    if ((controls?.[item] ?? restriction(status, trust, item)) === Infinity) return false
  return true
}

export function tariff(w: World, seller: string, buyer: string, item: number) {
  if (seller === buyer) return 0
  if (auction?.world === w) {
    const row = schedule(w, auction, seller, buyer)
    const rate = row.rates[item]
    if (rate !== undefined) return rate
    if (row.treaty && row.controls?.[item] !== undefined) {
      const full = row.controls[item]
      if (full === Infinity) return Infinity
      const scale = concession(w, row.key, buyer, item, row.status)
      return (row.rates[item] = scale === 0 ? row.treaty.free[item]
        : scale === 0.5 ? row.treaty.preferred[item] : full)
    }
    return (row.rates[item] = itemRate(w, buyer, item, row.key, row.status, row.trust))
  }
  const key = relationKey(seller, buyer)
  return itemRate(w, buyer, item, key, regime(w, seller, buyer, key))
}

function itemRate(
  w: World,
  buyer: string,
  item: number,
  key: string,
  status: string,
  trust = w.relations[key] ?? 0,
) {
  const fixed = restriction(status, trust, item)
  if (fixed !== undefined) return fixed
  const f = w.factions[buyer]
  // The ordinary and emergency components use the same customs partner.
  const partner = tariffPartner(w, f)
  const base = ordinaryRate(f, item, partner) * concession(w, key, buyer, item, status)
  return Math.min(ceiling, base + (emergencyRate(w, f, item, partner)?.rate ?? 0))
}
export function treatyInfo(
  w: World,
  seller: string,
  buyer: string,
  item: number,
) {
  const key = relationKey(seller, buyer),
    t = w.treaties?.[key]
  const status = regime(w, seller, buyer)
  const scale = concession(w, key, buyer, item, status)
  const canApply =
    status === '通常通商' ||
    status === '優遇貿易協定' ||
    status === '自由貿易協定'
  const allowed = Number.isFinite(tariff(w, seller, buyer, item))
  const duty =
    canApply && allowed ? emergencyDuty(w, w.factions[buyer], item) : undefined
  if (!t && !duty) return
  const emergency = duty
    ? Math.max(
        0,
        Math.min(
          duty.rate,
          ceiling - ordinaryTariff(w, w.factions[buyer], item) * scale,
        ),
      )
    : 0
  const treatment = !allowed
    ? '禁輸'
    : !canApply
      ? status
      : scale === 0
        ? '協定免税'
        : scale === 0.5
          ? '優遇・半減'
          : status === '自由貿易協定'
            ? '保護品目'
            : status === '優遇貿易協定'
              ? '優遇対象外'
              : '通常税率'
  return {
    reason:
      !canApply && status !== '関税同盟'
        ? status
        : (t?.reason ?? '二国間の取引実績なし'),
    balance: t?.sides[buyer].balance ?? 0,
    benefit: t?.sides[buyer].benefit ?? 0,
    otherBenefit: t?.sides[seller].benefit ?? 0,
    treatment,
    emergency,
    until: emergency ? duty?.until : undefined,
    periods: t?.periods ?? 0,
  }
}
function isStrategic(item: number) {
  return item >= 34 || item === 13 || item === 21 || item === 26
}
const ceiling = 0.55
export function tariffPolicyRate(f: Faction) {
  return baseRates[f.policy ?? stance(f)]
}
export function standardTariff(f: Faction, item: number) {
  const rate = tariffPolicyRate(f)
  const strategic = isStrategic(item)
  return (
    Math.round(
      100 * Math.min(0.55, rate * (item < 15 ? 0.55 : strategic ? 1.55 : 1.1)),
    ) / 100
  )
}
function nationalTariff(f: Faction, item: number) {
  return Math.min(
    ceiling,
    Math.max(0, standardTariff(f, item) + (f.duties?.adjustment[item] ?? 0)),
  )
}
export function tariffPartner(w: World, f: Faction): Faction | undefined {
  const partner = f.customsPartner && w.factions[f.customsPartner]
  return partner &&
    !partner.mergedInto &&
    partner.customsPartner === f.id &&
    (w.relations[relationKey(f.id, partner.id)] ?? 0) >= 80 &&
    !w.wars.some(
      (r) =>
        (r.attacker === f.id && r.defender === partner.id) ||
        (r.defender === f.id && r.attacker === partner.id),
    )
    ? partner
    : undefined
}
export function ordinaryTariff(w: World, f: Faction, item: number) {
  return ordinaryRate(f, item, tariffPartner(w, f))
}
function ordinaryRate(f: Faction, item: number, partner?: Faction) {
  const national = nationalTariff(f, item)
  return partner ? (national + nationalTariff(partner, item)) / 2 : national
}
// Quarter-by-quarter reassessment. Supply pressure and budget constraints can
// outweigh a nation's usual preferences. Treaty status follows diplomacy.
export function reviewPolicies(w: World) {
  if ((w.day - START_DAY) % 90 !== 0) return
  const live = engine?.world
  const members = Object.values(w.factions).filter((f) => !f.mergedInto)
  if (live) return quarter(live, w, members, policies, baseRates, ceiling)
  const capacity = nationalCapacity(w)
  for (const f of members) {
    f.policy ??= stance(f)
    f.tradeCabinet ??= {
      since: w.day,
      reviews: 0,
      pressure: w.bases[f.capitalId]?.welfare ?? 1,
    }
    assessDuties(w, f, capacity[f.id], standardTariff, () => ceiling)
  }
  if (w.day > START_DAY) negotiate(w, members)
}

// Quarterly evidence, but national calendars for decisions and real-time
// expiration. A brief local shortage is not a permanent change of mandate.
export function tradeCalendar(w: World) {
  if (engine?.world) return hearings(engine.world, w, policies)
  const elapsed = (w.day - START_DAY) % 90
  const review = elapsed >= 1 && elapsed <= 29
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto) continue
    const hearing = review && elapsed === reviewDelay(w, f)
    if (!hearing) {
      if (f.safeguards) expireSafeguards(w, f)
      continue
    }
    reviewSafeguards(w, f)
    const b = w.bases[f.capitalId]
    const cabinet = (f.tradeCabinet ??= {
      since: w.day,
      reviews: 0,
      pressure: b?.welfare ?? 1,
    })
    const war = w.wars.some((x) => x.attacker === f.id || x.defender === f.id)
    cabinet.pressure += 0.45 * ((b?.welfare ?? 1) - cabinet.pressure)
    const shortage = cabinet.pressure < (f.policy === '自由貿易' ? 0.78 : 0.52)
    const next = war ? '軍事経済' : shortage ? '自由貿易' : stance(f)
    if (next === f.policy) {
      cabinet.candidate = undefined
      cabinet.reviews = 0
      continue
    }
    cabinet.reviews = cabinet.candidate === next ? cabinet.reviews + 1 : 1
    cabinet.candidate = next
    if (!war && (cabinet.reviews < 2 || w.day - cabinet.since < 360)) continue
    if (f.policy && b)
      record(
        w,
        'diplomacy',
        f.name + 'が通商方針を「' + next + '」に変更',
        [f.id],
        b.bodyId,
      )
    f.policy = next
    cabinet.since = w.day
    cabinet.candidate = undefined
    cabinet.reviews = 0
  }
}
