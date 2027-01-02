import {
  efficiencyGrade,
  efficiencyLabel,
  matchingEfficiency,
} from '../data/efficiency'
import { diggingAt } from './ore'
import { localTech } from './localTech'
import { installedTech } from './methods'
import { usage } from './households'
import { laborEfficiency } from './staffingFactor'
import { clamp, empty, resources } from './core'
import { miningDemand } from './mining'
import type { Base, Faction, Resource } from './types'
import data from '../data/economy.json'
import { moons } from '../data/moons'

// One capacity unit is a standard line rated for the daily consumption of
// 1,000 people. The founding package sets this only once.
export function installed(b: Base) {
  return b.industry ?? (b.unmanned ? 100 : Math.max(0.02, b.population / 1000))
}
export function industrialDemand(b: Base, r: Resource) {
  return b.unmanned
    ? miningDemand[r]
    : Math.max(0.02, b.population / 1000) *
        data.resources[r].demand *
        usage(b, resources.indexOf(r))
}
function automatic(b: Base, f: Faction) {
  return b.unmanned
    ? 1
    : Math.min(
        0.96,
        0.1 +
          (efficiencyGrade(installedTech(b, 1, f).automation ?? 1) - 1) * 0.2 +
          (moons[b.bodyId]?.parent === 'jupiter' ? 0.05 : 0),
      )
}

function specialty(b: Base) {
  if (b.ring) return '回転居住区・造船支援'
  if (b.kind === 'station') return '軌道整備・旅客'
  switch (b.bodyId) {
    case 'earth':
      return b.cityFocus ?? '消費市場・研究開発'
    case 'moon':
      return '低重力造船・打ち上げ'
    case 'mercury':
      return '太陽光発電・金属精錬'
    case 'mars':
      return '農業・域内自給'
    case 'titan':
      return '炭化水素・化学工業'
    case 'io':
      return '地熱発電・自動精錬'
  }
  if (moons[b.bodyId]?.parent === 'jupiter') return '氷資源・自動重工業'
  return data.bodies[b.bodyId as keyof typeof data.bodies]?.yield[0] > 1
    ? '氷資源・燃料製造'
    : '鉱物採掘・資材供給'
}

export const automatedYard = '自動造船所'
export { shipParts, hullParts } from './hull'

// A dry dock requires actual launch infrastructure. An elevator, warehouse
// or an ordinary staffed dock at a robotic mine cannot perform that job.
export function yardPotential(b: Base) {
  const dock = b.facilities[5]
  if (
    !dock?.level ||
    dock.type !== (b.unmanned ? automatedYard : '造船所') ||
    b.kind === 'station' ||
    b.blockade ||
    b.status === 'abandoned' ||
    b.status === 'evacuating' ||
    b.damage >= 0.3 ||
    (b.maintenancePaid ?? 1) < 0.8 ||
    !b.stock.energy ||
    !b.stock.metal ||
    (!b.unmanned && b.population < 1)
  )
    return 0
  return (b.maintenancePaid ?? 1) * (1 - b.damage)
}

// Hull tonnage one slip is fitted out for. Beyond a small town it hardly grows
// with the place around it: a ship is no larger beside a great city.
export function slipTonnes(b: Base) {
  const lines = installed(b)
  return Math.min(250 * lines, 820 + 20 * lines, 12000)
}

// Condition and staffing of one slip. The level of the dock counts its slips,
// which all work at this pace.
export function shipyardLevel(b: Base) {
  const shop = b.businesses?.造船所
  if (shop?.state === '閉鎖' || shop?.state === '休止') return 0
  return yardPotential(b) * (shop?.rate ?? 1) * laborEfficiency(b, '造船所')
}

// Eligibility for construction. Once paid for, a completed dock continues
// to operate under a smaller workforce or after a transfer of sovereignty.
export function shipyardRequirement(b: Base, f: Faction): string | undefined {
  if (b.kind === 'station') return '軌道ステーションは建造対象外'
  if (b.status === 'abandoned') return '放棄された拠点'
  if (b.blockade) return '封鎖の解除'
  if (b.status === 'evacuating') return '避難中'
  if (b.damage >= 0.3) return '損傷30%未満'
  if ((b.maintenancePaid ?? 1) < 0.8) return '保守費80%以上'
  if (!b.stock.metal || !b.stock.energy) return '金属と電力の確保'
  if (b.facilities[5]?.level) {
    if (b.unmanned && b.facilities[5].type !== automatedYard)
      return '無人基地には自動造船所が必要'
    if (!b.unmanned && !b.population) return '造船要員不足'
    return
  }
  if (b.kind === 'city') return
  if (b.status !== 'stable') return '拠点の安定'
  if (b.unmanned) {
    if (
      localTech(b, f).automation < matchingEfficiency[5] ||
      localTech(b, f).shipbuilding < 5
    )
      return efficiencyLabel(matchingEfficiency[5]) + '・造船Lv.5'
    if (installed(b) < 100) return '工業力100以上'
    if (b.facilities[1].level < 4 || b.facilities[2].level < 4)
      return '採掘と発電がともにLv.4以上'
    if (
      b.stock.metal < b.reserves.metal * 0.65 ||
      b.stock.energy < b.reserves.energy * 0.65
    )
      return '金属と電力の備蓄各65%以上'
  } else {
    if (localTech(b, f).shipbuilding < 2) return '造船Lv.2以上'
    if (b.population < 2000) return '造船要員に人口2,000人以上'
    if (installed(b) < 2) return '工業力2以上'
    if (b.facilities[1].level < 3 || b.facilities[2].level < 3)
      return '採掘と発電がともにLv.3以上'
    if (
      b.stock.metal < b.reserves.metal * 0.45 ||
      b.stock.energy < b.reserves.energy * 0.45
    )
      return '金属と電力の備蓄各45%以上'
  }
}
// Terrain affects the return on installed plant, not the number of people.
export function processYield(b: Base, f: Faction, r: Resource) {
  if (b.kind === 'city' && b.bodyId === 'earth') return data.cityEfficiency[r]
  switch (b.bodyId) {
    case 'moon':
      return r === 'metal' ? 1.12 : 1
    case 'mercury':
      return r === 'energy' ? 1.34 : r === 'metal' ? 1.22 : 1
    case 'mars':
      return r === 'food'
        ? 1.32
        : r === 'water' || r === 'energy' || r === 'fuel'
          ? 1.12
          : 1
    case 'titan':
      return r === 'fuel' ? 1.5 : 1
  }
  if (moons[b.bodyId]?.parent === 'jupiter')
    return r === 'metal'
      ? 1 + 0.12 * efficiencyGrade(installedTech(b, 1, f).automation ?? 1)
      : r === 'water' && b.bodyId !== 'io'
        ? 1.16
        : 1
  return 1
}

export function operatingUnits(b: Base, f: Faction) {
  const plant = (b.industry ??= installed(b))
  // Use a population proxy until a labor market has been
  // allocated. Once staffed, each facility applies its own efficiency.
  const labor =
    b.unmanned || b.labor
      ? 1
      : Math.min(1, Math.max(0.02, b.population / 1000) / plant)
  // Robots can keep installed machinery running through workforce losses.
  const staffing = labor + (1 - labor) * automatic(b, f)
  const reliability =
    1 - (b.kind === 'city' ? 0.024 : 0.3) * (1 - (b.maintenancePaid ?? 1))
  return plant * staffing * reliability
}

// Refining a unit of metal needs power, coolant and transport. Book the
// planned input in net daily balances. dailyLoad corrects for supply shocks.
export const refiningEnergy = 0.05
export function refiningInput(b: Base) {
  if (!b.deposit) return refiningEnergy * diggingAt(b, 1)
  return b.deposit.method === '現地精錬'
    ? 0.23
    : b.deposit.method === '鉱石曳航'
      ? 0.04
      : 0.16
}
export function operatingInputs(b: Base, refined: number) {
  const cost = (b.industrialInputs ??= empty())
  cost.energy = refiningInput(b) * refined
  cost.water = 0.012 * diggingAt(b, 1) * refined
  cost.fuel = 0.008 * diggingAt(b, 1) * refined
  b.balance.energy -= cost.energy
  b.balance.water -= cost.water
  b.balance.fuel -= cost.fuel
}
export function dailyLoad(b: Base) {
  const cost = b.industrialInputs
  if (!cost?.energy) return 1
  return Math.min(
    b.grid?.industrialLimit ?? 1,
    b.stock.energy / cost.energy,
    b.stock.water / cost.water,
    b.stock.fuel / cost.fuel,
  )
}

export function industrialExpansion(b: Base, f: Faction) {
  if (b.kind === 'station') return 0
  const n = installed(b)
  const local = b.unmanned ? 100 : Math.max(0.02, b.population / 1000)
  const industrial =
    b.bodyId === 'mercury' ||
    b.bodyId === 'moon' ||
    b.bodyId === 'titan' ||
    moons[b.bodyId]?.parent === 'jupiter'
  // A local demand shortfall can justify more plant. Export-oriented works
  // require automation plus actual orders that have drawn down inventory.
  const room = Math.min(
    b.stock.metal / b.reserves.metal,
    b.stock.fuel / b.reserves.fuel,
    b.stock.energy / b.reserves.energy,
  )
  const scale = industrial ? 0.4 : 0.18
  const demand =
    local *
    (1.04 +
      (room < 0.83
        ? (efficiencyGrade(installedTech(b, 1, f).automation ?? 1) - 1) * scale
        : 0))
  return demand > n * 1.04 ? Math.min(n * 0.35, demand - n) : 0
}

export function industrySummary(b: Base, f: Faction) {
  const active = b.status !== 'abandoned'
  const output = empty()
  const inputs =
    active && b.industrialInputs ? { ...b.industrialInputs } : empty()
  if (active) {
    const load = dailyLoad(b)
    for (const r of resources) {
      const weather =
        r === 'energy' ? b.energyDelta : r === 'food' ? b.foodDelta : 0
      const demand = industrialDemand(b, r)
      const daily = b.balance[r] + demand + inputs[r] + weather
      // Suppress cancellation noise after reconstructing output from net
      // balances. A stopped facility should report exactly zero production.
      output[r] =
        daily > 1e-12 * Math.max(1, demand)
          ? daily * (r === 'metal' ? load : 1)
          : 0
      inputs[r] *= load
    }
    inputs.fuel += b.grid?.fuel ?? 0
    inputs.water += b.grid?.feed ?? 0
    const c = b.cycles
    if (c) {
      inputs.water += c.waterInput
      inputs.energy += c.powerInput
      output.water = Math.max(0, output.water - c.lostWater)
      output.food = Math.max(0, output.food - c.lostFood)
      output.fuel = Math.max(0, output.fuel - c.lostFuel)
    }
  }
  return {
    specialty: specialty(b),
    capacity: installed(b),
    utilization: active ? clamp(b.utilization ?? 1, 1) : 0,
    automation: automatic(b, f),
    inputs,
    shipyards: shipyardLevel(b),
    output,
  }
}

// Capacity in units of 1,000 residents. Work through the same industry
// field used by recruitment, physical limits, storage and maintenance.
export function reviewCapacity(b: Base) {
  if (
    !b.industry ||
    b.kind === 'station' ||
    b.unmanned ||
    b.status === 'abandoned' ||
    b.population < 1
  )
    return false
  const active = b.industry
  let idle = b.standbyIndustry ?? 0
  const local = Math.max(0.02, b.population / 1000)
  const load = b.utilization ?? 1
  const paid = b.maintenancePaid ?? 1
  const repair = b.repairs?.due ? b.repairs.used / b.repairs.due : 1
  // Declining cities can mothball spare districts before missing a bill.
  // Keep 50% headroom under stress, above the 125% restart threshold.
  const city = b.kind === 'city'
  const short = paid < 1 || repair < 0.9
  const reserve = city && short ? 1.5 : 2
  const underused = short ? load < 0.55 : city && load < 0.35
  if (active > reserve * local && underused) {
    // Inquiries are prospective shipments. At severe urban damage the
    // city cannot export. Preserve the local reserve and park idle lines
    // more quickly as fewer of them can deliver anything.
    const emergency = b.kind === 'city' && b.damage >= 0.75
    let required = reserve * local
    const inquiries = b.plant?.inquiries
    if (!emergency && inquiries)
      for (let i = 0; i < resources.length; i++) {
        const rate = data.resources[resources[i]].demand
        if (rate > 0)
          required = Math.max(required, local + inquiries[i] / (30 * rate))
      }
    const pace = emergency ? 0.04 + 0.16 * b.damage : 0.04
    const cut = Math.max(0, Math.min(active - required, active * pace))
    b.industry -= cut
    idle += cut
  } else if (
    idle > 0 &&
    paid === 1 &&
    repair >= 0.9 &&
    b.damage < 0.25 &&
    !b.blockade &&
    b.stock.energy > 0 &&
    (active < 1.25 * local || load > 0.85)
  ) {
    const restored = Math.min(idle, active * 0.04)
    b.industry += restored
    idle -= restored
  }
  // Unserviced machines are progressively cannibalized without scrap income.
  if (idle > 0) idle *= 59 / 60
  b.standbyIndustry = idle > 1e-6 ? idle : undefined
  return active !== b.industry
}
