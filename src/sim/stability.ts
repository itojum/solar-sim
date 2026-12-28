import { foodCover } from './spoilage'
import { localTech } from './localTech'
import type { Base, ColonyStatus, World } from './types'
import { YEAR, clamp, record, empty } from './core'

export const statusNames: Record<ColonyStatus, string> = {
  settling: '定着中',
  stable: '安定',
  declining: '衰退',
  evacuating: '避難中',
  abandoned: '放棄',
  recovering: '復旧中',
}
export function ageYears(w: World, b: Base) {
  return Math.max(0, (w.day - (b.settledAt ?? b.founded)) / YEAR)
}
export function lifeReserves(b: Base) {
  return Math.min(
    b.stock.water / Math.max(1, b.reserves.water),
    b.stock.energy / Math.max(1, b.reserves.energy),
    foodCover(b),
  )
}

export function basicServices(b: Base) {
  return (
    b.facilities[2].level >= 2 &&
    (b.unmanned
      ? b.facilities[1].level >= 2
      : b.facilities[3].level >= 2 && (b.habitat?.level ?? 0) >= 2)
  )
}

function operational(b: Base) {
  return (
    !b.blockade &&
    b.damage < 0.3 &&
    b.unrest < 65 &&
    (b.maintenancePaid ?? 1) >= 0.8 &&
    (b.cycles?.oxygenCoverage ?? 1) >= 0.95 &&
    (b.kind !== 'colony' || (b.status === 'stable' && basicServices(b)))
  )
}

function hasSurplus(b: Base) {
  // Called for each possible supplier. Keep the strict reserve and net
  // production tests separate, with today's weather only for power and food.
  const s = b.stock, r = b.reserves, v = b.balance, m = b.maintenance
  return (
    (s.water > r.water * 0.7 && v.water > (m?.water ?? 0) / 30) ||
    (s.metal > r.metal * 0.7 && v.metal > (m?.metal ?? 0) / 30) ||
    (s.energy > r.energy * 0.7 && v.energy + b.energyDelta > (m?.energy ?? 0) / 30) ||
    (s.food > r.food * 0.7 && v.food + b.foodDelta > (m?.food ?? 0) / 30) ||
    (s.fuel > r.fuel * 0.7 && v.fuel > (m?.fuel ?? 0) / 30)
  )
}

// The UI asks for explanations. The simulation calls the same tests without
// allocating a report on each comparison between ports.
type Service = 'birth' | 'export' | 'tourism'
function ready(b: Base, service: Service, issues?: string[]) {
  const colony = b.kind === 'colony'
  const tourism = service === 'tourism'
  const trade = service === 'export'
  if (b.unmanned && !trade) {
    issues?.push('無人基地')
    return false
  }
  let ok = true
  if (b.blockade) {
    issues?.push('封鎖の解除')
    ok = false
  }
  if (tourism ? b.damage > 0.15 : b.damage >= 0.3) {
    issues?.push(tourism ? '損傷15%以下' : '損傷30%未満')
    ok = false
  }
  if (b.unrest >= (tourism ? 45 : 65)) {
    issues?.push(tourism ? '不満45未満' : '不満65未満')
    ok = false
  }
  if ((b.maintenancePaid ?? 1) < (tourism ? 1 : 0.8)) {
    issues?.push(tourism ? '保守費の全額確保' : '保守費80%以上')
    ok = false
  }
  const reserve = trade ? 0.28 : colony && tourism ? 0.42 : 0.2
  if ((b.cycles?.oxygenCoverage ?? 1) < 0.95) {
    issues?.push('酸素需要の95%以上を確保')
    ok = false
  }
  if (lifeReserves(b) < reserve) {
    issues?.push(
      (b.unmanned ? '水・電力' : '水・電力・食料') +
        'の備蓄各' +
        Math.round(100 * reserve) +
        '%以上',
    )
    ok = false
  }
  if (!trade && b.capacity - b.population - (b.visitors ?? 0) < 1) {
    issues?.push('居住区の空き')
    ok = false
  }
  if (trade && b.kind === 'city' && b.stock.metal < b.reserves.metal * 0.2) {
    issues?.push('金属備蓄20%以上')
    ok = false
  }
  if (trade && b.stock.fuel < b.reserves.fuel * 0.12) {
    issues?.push('燃料備蓄12%以上')
    ok = false
  }
  if (b.kind === 'station' && !tourism) {
    issues?.push('軌道ステーションは対象外')
    return false
  }
  if (!colony) return ok
  if (!ok && !issues) return false
  if (b.status !== 'stable') {
    issues?.push('拠点の安定')
    ok = false
  }
  const stability = tourism ? 80 : trade ? 68 : 65
  if ((b.stability ?? 0) < stability) {
    issues?.push('安定度' + stability + '以上')
    ok = false
  }
  const population = tourism ? 1000 : trade ? 150 : 80
  if (!b.unmanned && b.population < population) {
    issues?.push('人口' + population + '人以上')
    ok = false
  }
  if (b.facilities[2].level < 2) {
    issues?.push('発電設備Lv.2')
    ok = false
  }
  if (!b.unmanned && (b.habitat?.level ?? 0) < (tourism ? 3 : 2)) {
    issues?.push(tourism ? '居住ドームLv.3' : '居住ドームLv.2')
    ok = false
  }
  if (!b.unmanned && b.facilities[3].level < 2) {
    issues?.push('農場Lv.2')
    ok = false
  }
  if (tourism && b.facilities[0].level < 2) {
    issues?.push('浄水施設Lv.2')
    ok = false
  }
  if (trade) {
    if (b.facilities[1].level < 2) {
      issues?.push('採掘場Lv.2')
      ok = false
    }
    if ((ok || issues) && !hasSurplus(b)) {
      issues?.push('生産余剰と備蓄70%超の品目')
      ok = false
    }
  }
  return ok
}

export function readiness(b: Base) {
  const result: Record<Service, string[]> = {
    birth: [],
    export: [],
    tourism: [],
  }
  for (const key of ['birth', 'export', 'tourism'] as const)
    ready(b, key, result[key])
  return result
}
export const canGrow = (b: Base) => ready(b, 'birth')
export const canExport = (_w: World, b: Base) => ready(b, 'export')
export const canTour = (_w: World, b: Base) => ready(b, 'tourism')
export function canAcceptResidents(_w: World, b: Base) {
  return (
    !b.unmanned && operational(b) && b.population > 0 && lifeReserves(b) >= 0.18
  )
}

// A legacy outpost qualifies on its present infrastructure and supplies,
// irrespective of the founding year or past uncertainty in the archive.
export function initStability(_w: World, b: Base) {
  if (b.kind !== 'colony' || b.status !== undefined) return
  const mature = basicServices(b)
  b.stability = mature ? (lifeReserves(b) > 0.2 ? 78 : 45) : 32
  b.status = !mature ? 'settling' : b.stability > 60 ? 'stable' : 'declining'
  b.secureMonths = b.criticalMonths = 0
}

export function revive(w: World, b: Base) {
  b.basicCoverage = undefined
  b.escapeSeats = undefined
  b.settledAt = w.day
  b.stability = 28
  b.status = 'recovering'
  b.unrest = 12
  b.identity = 0
  b.shortages = b.criticalMonths = b.secureMonths = 0
  b.abandonedAt = undefined
}

export function abandon(w: World, b: Base, reason: string) {
  if (b.status === 'abandoned') return
  b.abandonedAt = w.day
  b.status = 'abandoned'
  b.methodHistory = undefined
  if (b.cycles) {
    b.cycles.oxygenReserve = b.cycles.oxygenUsed = b.cycles.oxygenReturned = 0
  }
  // Deposits nobody is left to claim fall to the state.
  const estate = (b.households?.groups ?? []).reduce(
    (sum, g) => sum + g.savings,
    0,
  )
  const treasury = w.factions[b.ownerId].budget
  if (treasury) treasury.reserves += estate
  b.demography = undefined
  b.academy = undefined
  b.labor = undefined
  b.households = undefined
  b.transfer = undefined
  b.enterpriseStock = undefined
  b.serviceSales = undefined
  b.serviceMarket = undefined
  b.serviceDemand = undefined
  for (const x of Object.values(b.businesses ?? {}))
    x.workers = x.jobs = x.payroll = x.openings = 0
  b.stability = 0
  b.population =
    b.growth =
    b.production =
    b.normalProduction =
    b.normalFood =
    b.normalEnergy =
      0
  b.energyDelta = b.foodDelta = 0
  b.balance = empty()
  b.stock = empty()
  b.maintenance = empty()
  b.construction = undefined
  b.homesite = undefined
  b.slipway = undefined
  b.suspended = undefined
  b.maintenancePaid = undefined
  b.repairs = undefined
  b.unrest = b.identity = 0
  // Political identity belongs to the country, not a specific port. Keep
  // its archive and allow resettlement even if no residents are left.
  const f = w.factions[b.ownerId]
  let successor: Base | undefined
  for (const id in w.bases) {
    const candidate = w.bases[id]
    if (
      candidate.ownerId === f.id &&
      candidate.population >= 1 &&
      candidate.status !== 'abandoned' &&
      (!successor || candidate.population > successor.population)
    )
      successor = candidate
  }
  let outcome = ''
  if (!successor) outcome = '。' + f.name + 'の常住人口がゼロになった'
  else if (f.capitalId === b.id) {
    f.capitalId = successor.id
    outcome = '。' + f.name + 'は' + successor.name + 'に首都を移転'
  }
  record(
    w,
    'crisis',
    b.name + 'は' + reason + 'により放棄された' + outcome,
    [b.ownerId, b.id],
    b.bodyId,
  )
}

// Monthly review before the normal facility upgrade resets shortage counters.
// Recovery requires a continuous run of well-supplied months; a single delivery
// cannot erase damage, lift a blockade or immediately restart births.
export function updateColony(w: World, b: Base) {
  if (b.status === 'abandoned') return
  if (b.kind !== 'colony') {
    if (b.population < 1) abandon(w, b, '常住者の不在')
    return
  }
  initStability(w, b)
  if (!b.unmanned && b.population < 1) {
    abandon(w, b, '全住民の退避')
    return
  }
  const maintenance = b.maintenancePaid ?? 1
  const reserve = lifeReserves(b)
  const danger = reserve < 0.045 || b.damage >= 0.62
  const secure =
    maintenance >= 0.8 &&
    reserve >= 0.22 &&
    b.damage < 0.27 &&
    !b.blockade &&
    b.unrest < 62
  b.criticalMonths = danger
    ? (b.criticalMonths ?? 0) + 1
    : Math.max(0, (b.criticalMonths ?? 0) - 2)
  b.secureMonths = secure ? (b.secureMonths ?? 0) + 1 : 0
  const previous = b.status
  const f = w.factions[b.ownerId]
  const services =
    b.facilities[2].level +
    (b.unmanned ? b.facilities[1].level : (b.habitat?.level ?? 0))
  const capacity =
    30 +
    Math.min(28, services * 4) +
    Math.min(32, reserve * 61) +
    (b.unmanned ? localTech(b, f).mining : localTech(b, f).life) * 2
  const stress =
    b.damage * 58 +
    (1 - maintenance) * 28 +
    (b.blockade ? 24 : 0) +
    b.unrest * 0.26 +
    Math.min(22, b.shortages * 0.4) +
    (danger ? 36 : 0)
  const target = clamp(capacity - stress)
  const prior = b.stability ?? 32
  b.stability = clamp(prior + clamp((target - prior) * 0.18, 2.4, -9))
  // A distant colony can have a long period without deliveries; severe losses
  // require persistent failure of essential supplies rather than one bad month.
  if (
    b.criticalMonths >= 18 &&
    b.population <= 20000 * localTech(b, f).life &&
    b.stability < 13 &&
    (reserve === 0 || b.damage > 0.95)
  ) {
    abandon(w, b, b.unmanned ? '採掘設備の停止' : '生命維持設備の停止')
    return
  }
  if (!b.unmanned && b.criticalMonths >= 7 && b.stability < 32)
    b.status = 'evacuating'
  else if (
    b.criticalMonths >= 2 ||
    b.stability < 27 ||
    b.damage >= 0.44 ||
    (previous === 'stable' && (b.stability < 53 || !basicServices(b)))
  )
    b.status = 'declining'
  else if (previous === 'evacuating' || previous === 'declining') {
    if (b.secureMonths >= 3) b.status = 'recovering'
    else b.status = 'declining'
  } else if (basicServices(b) && secure && b.stability >= 65)
    b.status = 'stable'
  if (b.status === previous) return
  const change =
    b.status === 'evacuating'
      ? 'で生命維持が困難となり、避難を要請'
      : b.status === 'declining'
        ? 'で' +
          (b.damage > 0.4 ? '設備損傷' : b.blockade ? '封鎖' : '物資不足') +
          'により機能が低下'
        : b.status === 'recovering'
          ? 'で備蓄が回復し、復旧が始まった'
          : b.unmanned
            ? 'で無人採掘設備の稼働が安定'
            : 'で生活基盤が安定し、定住が進み始めた'
  record(
    w,
    b.status === 'declining' || b.status === 'evacuating'
      ? 'crisis'
      : 'development',
    b.name + change,
    [b.ownerId, b.id],
    b.bodyId,
  )
}
