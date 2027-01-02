import { branchRow, present } from './branchLedger'
import * as branchFacts from './branchFacts'
import { isContractor } from './contractWork'
import { methodPeriod } from './smallEconomy'
import { eraOf, maxLevel } from '../data/technology'
import { plantLines } from './pitLines'
import { staffingRatio } from './automation'
import { localTech, reviewLocal } from './localTech'
import { sponsorYard } from './investment'
// Ownership of a blueprint is national; plant and machinery remain at the site,
// including after independence, occupation and repopulation.
import type { Base, Business, Faction, Tech, World } from './types'
import { record, levelName } from './core'
import { countryTurn, decisionMonths } from './rotation'
import { workRate } from './construction'
import { layOutEquipment } from './shapes'
import { farmLaborRatio, type ToolLevel } from './workstations'
import { enterprises, factoryItems, firstFactory } from './factories'

type Levels = Faction['tech']
type Retrofit = {
  branch: Tech
  level: number
  cost: number
  metal: number
  power: number
  improvement: number
  duration: number
  done: number
  pilot: boolean
}
export type Equipment = {
  procedures?: number
  tools?: ToolLevel
  cluster?: number
  levels: Levels
  reason: string
  // Flat rolling window of 12 closings. Store only the quantities needed to
  // decide if extra capacity or a lower wage bill justifies a shutdown.
  samples: number
  head: number
  trial?: Retrofit
  offer?: Retrofit
  commissioned?: number
}

const fields: Record<string, Tech[]> = {
  浄水施設: ['life', 'mining'],
  冷却水再生装置: ['life', 'mining'],
  採掘場: ['mining'],
  無人採掘場: ['mining'],
  太陽光パネル群: ['energy'],
  地熱発電所: ['energy'],
  農場: ['life', 'terraform'],
  燃料工場: ['propulsion', 'life'],
  燃料精製機: ['propulsion', 'life'],
  造船所: ['propulsion', 'shipbuilding', 'navigation', 'energy'],
  炭素鉱山: ['mining'],
  ケイ石鉱山: ['mining'],
  銅鉱山: ['mining'],
  チタン鉱山: ['mining'],
  希土類鉱山: ['mining'],
  リン鉱山: ['mining'],
  ウラン鉱山: ['mining'],
  炭化水素採取場: ['mining'],
  製鋼所: ['mining'],
  アルミ合金工場: ['mining'],
  酸素プラント: ['life', 'mining'],
  窒素プラント: ['life', 'mining'],
  ガラス工場: ['terraform'],
  建材工場: ['terraform'],
  樹脂工場: ['life'],
  化学薬品工場: ['life'],
  肥料工場: ['life'],
  半導体工場: ['navigation'],
  電子部品工場: ['navigation'],
  蓄電池工場: ['energy'],
  太陽電池工場: ['energy'],
  生命維持装置工場: ['life'],
  医薬品工場: ['medicine'],
  食品工場: ['life'],
  推進器工場: ['propulsion', 'shipbuilding'],
  船体部材工場: ['shipbuilding'],
  航法装置工場: ['navigation'],
  兵器工場: ['weapons'],
  弾薬工場: ['weapons'],
  核燃料工場: ['energy'],
  医療: ['medicine'],
  介護: ['medicine'],
  保育: ['medicine'],
  情報通信: ['navigation'],
  '旅客・観光': ['navigation'],
  '教育・職業訓練': ['navigation'],
}
const standalone: Tech[] = ['automation']
for (const name in fields) fields[name].push('automation')
export function methodGroups(name: string) {
  return fields[name] ?? standalone
}

export function methodAutomation(b: Base, name: string, fallback: number) {
  return b.equipment?.[name]?.levels.automation ?? fallback
}
export function methodTech(b: Base, name: string, f: Faction) {
  return b.equipment?.[name]?.levels ?? localTech(b, f)
}
export function installedTech(b: Base, slot: number, f: Faction) {
  return methodTech(b, slot === 5 ? '造船所' : b.facilities[slot]?.type, f)
}
// A plant is converted one section at a time while the others keep running.
// Larger sites have more interdependent sections, so the work and its bill
// grow with staff while any one month costs and stops no more than before.
// Later generations tie more of the plant together: each takes longer to
// convert, and the gap between large and small sites widens. Running with
// fewer people changes how the whole site works, so efficiency spreads through
// large sites more slowly than new equipment for a single field.
const sectionStaff = 3000
export function conversionSections(staff: number, level: number, branch: Tech) {
  const growth =
    branch === 'automation'
      ? 0.3 + 0.05 * Math.min(level, 6)
      : 0.15 + 0.07 * level
  return Math.max(1, (staff / sectionStaff) ** growth)
}
const sectionMonths = (branch: Tech, level: number) =>
  branch === 'automation' ? Math.max(2, level - 3) : level < 3 ? 2 : level + 1
export function retrofitRate(b: Base, name: string) {
  return equipmentRate(b.equipment?.[name])
}
export function equipmentRate(gear?: Equipment) {
  const job = gear?.trial
  // Pilot lines run in parallel, then only one section at a time is offline.
  if (!job) return 1
  const stopped = job.pilot && job.done < 1 ? 0.03 : 0.16
  return 1 - (stopped * sectionMonths(job.branch, job.level)) / job.duration
}
export function methodAdoption(b: Base, branch: Tech, requiredLevel: number) {
  let total = 0,
    operating = 0
  if (b.status !== 'abandoned')
    for (const name in b.equipment) {
      if (!methodGroups(name).includes(branch)) continue
      const shop = b.businesses?.[name]
      if (shop?.state === '閉鎖') continue
      const units = (b.industry ?? 1) * plantLines(shop)
      total += units
      if (
        b.equipment[name].levels[branch] >= requiredLevel &&
        shop?.state !== '休止'
      )
        operating +=
          units *
          Math.min(1, shop?.rate ?? 1) *
          retrofitRate(b, name) *
          (1 - b.damage)
    }
  return { total, operating }
}
function fresh(b: Base, f: Faction): Equipment {
  return layOutEquipment({
    levels: { ...localTech(b, f) },
    reason: '新設設備・決算待ち',
    samples: 0,
    head: 0,
  })
}
export function initializeMethods(b: Base, f: Faction) {
  const gear = (b.equipment ??= {})
  for (const name of enterprises(b)) {
    if (name === '研究所' || name === '大学' || isContractor(name)) continue
    gear[name] ??= fresh(b, f)
  }
}
const offices = new Set([
  '情報通信',
  '金融・保険',
  '教育・職業訓練',
  '商業・生活支援',
  '旅客・観光',
])
const processing = (name: string) => factoryItems(name)[0] >= firstFactory

export function installOpeningTools(
  b: Base,
  f: Faction,
  [machines, systems, farm]: [ToolLevel, ToolLevel, ToolLevel],
) {
  const gear = (b.equipment ??= {})
  for (const name of b.factories ?? [])
    if (processing(name)) (gear[name] ??= fresh(b, f)).tools = machines
  ;(gear.農場 ??= fresh(b, f)).tools = farm
  for (const name of offices) (gear[name] ??= fresh(b, f)).tools = systems
}

// One year of results, six columns for each turn of the country.
const span = (6 * 12) / decisionMonths

function remember(x: Equipment, s: Business, b: Base, name: string) {
  const h = ((b.methodHistory ??= {})[name] ??= [])
  if (!h.length) x.head = x.samples = 0
  if (h.length > span) {
    // Saves from monthly sampling hold up to twelve rows. Keep the latest.
    const head = x.head % h.length
    h.push(...h.splice(0, head))
    h.splice(0, h.length - span)
    x.head = 0
  }
  x.head %= span
  x.samples = Math.min(span / 6, x.samples + 1)
  let orders = 0
  const p = b.plant
  // Every plant has a single catalogue product. Services have none.
  const id = factoryItems(name)[0]
  if (p && id !== undefined)
    orders = Math.max(0, (p.forecast?.[id] ?? 0) - p.made[id]) * p.price[id]
  const clinic = name === '医療' ? b.serviceMarket?.医療 : undefined
  if (clinic)
    orders += Math.max(0, clinic.orders - clinic.served) * clinic.price
  const row = branchRow(s)
  if (row) {
    const a = row.columns
    h[x.head] = a.present[row.id] & present.revenue ? a.revenue[row.id] : 0
    h[x.head + 2] = a.profit[row.id]
  } else {
    h[x.head] = s.revenue ?? 0
    h[x.head + 2] = s.profit
  }
  h[x.head + 1] = s.payroll ?? 0
  h[x.head + 3] = orders
  h[x.head + 4] = p?.unitCost?.[1] ?? 2.1
  h[x.head + 5] = p?.unitCost?.[2] ?? 0.55
  x.head = (x.head + 6) % span
  return h
}
function quote(
  b: Base,
  name: string,
  s: Business,
  x: Equipment,
  known: Levels,
  h: number[],
) {
  const groups = methodGroups(name)
  let pending = false
  for (const t of groups) {
    if (known[t] > x.levels[t]) {
      pending = true
      break
    }
  }
  if (!pending) {
    x.offer = undefined
    return '利用できる技術を導入済み'
  }
  let wages = 0,
    revenue = 0,
    profit = 0,
    orders = 0,
    metalPrice = 0,
    powerPrice = 0
  const n = h.length / 6
  for (let i = 0; i < h.length; i += 6) {
    revenue += h[i]
    wages += h[i + 1]
    profit += h[i + 2]
    orders += h[i + 3]
    metalPrice += h[i + 4]
    powerPrice += h[i + 5]
  }
  const yard = name === '造船所'
  const capacity = plantLines(s) * (b.industry ?? 0.02)
  const margin = profit / Math.max(0.000001, revenue)
  // Dock equipment scales with its berths, not the population of an
  // entire city. A few large hull sales should not price out an upgrade.
  const docks = b.facilities[5]?.level ?? 0
  const value = yard
    ? Math.max(8 * docks, Math.min(80 * docks, (revenue * 0.08 + wages) / n))
    : Math.max(0.0001 * capacity, (revenue + wages) / n)
  let best: Retrofit | undefined
  let gain = -Infinity
  const breakageRate = Math.max(0, profit / n)
  const shortage = Math.min(value, orders / n)
  const vacancy = s.openings
    ? Math.max(0, 1 - (s.workers ?? 0) / s.openings)
    : 0
  for (const branch of groups) {
    const level = x.levels[branch] + 1
    if (known[branch] < level) continue
    const robotic = branch === 'automation'
    const era = eraOf(branch, level)
    const pilot = era >= 3
    const months = sectionMonths(branch, level)
    const sections = conversionSections(
      b.unmanned ? 0 : (s.workers ?? 0),
      level,
      branch,
    )
    const duration = months * sections
    const metal = value * (0.008 + 0.001 * era) * sections
    const power = metal * (robotic ? 3 + 0.35 * (era - 2) : 1.8)
    const cost = (metal * metalPrice + power * powerPrice) / n
    const maintenance = (0.08 * cost) / sections
    const breakage = 0.16 * months * breakageRate
    // Only unfilled positions or hours released through attrition are
    // recoverable within the investment horizon.
    const saved = robotic
      ? 1 -
        (staffingRatio(name, level) / staffingRatio(name, level - 1)) *
          (name === '農場' ? farmLaborRatio(x.tools ?? 2) : 1)
      : 0
    const efficiency = robotic
      ? (Math.min(0.35, saved) * wages) / n +
        Math.min(vacancy, saved) * value * 0.36
      : (name === '医療' ? 0.048 : 0.014) * value
    const premium =
      yard && (b.shipOrders?.length || b.yardActivity?.quoted !== undefined)
        ? (branch === 'propulsion'
            ? 0.09
            : branch === 'shipbuilding'
              ? 0.065
              : 0.03) * value
        : 0
    const improvement =
      efficiency +
      premium +
      (0.07 + Math.max(-0.04, Math.min(0.1, margin))) * shortage -
      maintenance
    // Plant that takes decades to convert is also kept in use for longer.
    const net = improvement * (36 + duration) - cost - breakage
    if (net > gain) {
      gain = net
      best = {
        branch,
        level,
        cost,
        metal,
        power,
        improvement,
        duration,
        done: 0,
        pilot,
      }
    }
  }
  x.offer = best
  if (!best) return '利用できる技術を導入済み'
  if (gain <= 0) return '改修・休業費を回収できる見込みがない'

  return ''
}

function delay(b: Base, s: Business, r: Retrofit, share: number) {
  if (b.blockade || b.damage > 0.3 || (b.maintenancePaid ?? 1) < 0.8)
    return '封鎖解除・設備保守待ち'
  if (!b.unmanned) {
    const qualified = b.academy?.engineers ?? 0
    const needed = Math.ceil(
      (s.jobs ?? 0) * 0.02 * (eraOf(r.branch, r.level) - 1),
    )
    if (!s.workers || qualified < needed) return '技術者・操業要員不足'
  }
  if (b.stock.energy < r.power * share + 0.22 * b.reserves.energy)
    return '操業電力の確保待ち'
  if (b.stock.metal < r.metal * share + 0.15 * b.reserves.metal)
    return '交換部材の調達待ち'
  return ''
}

function fullyUpgraded(name: string, x: Equipment) {
  // Every method group includes automation. Reject the common unfinished
  // case without enumerating the technology group or allocating a callback.
  if (x.levels.automation !== maxLevel('automation')) return false
  for (const t of methodGroups(name))
    if (t !== 'automation' && x.levels[t] !== maxLevel(t)) return false
  return true
}

export function reviewMethods(w: World, b: Base, f: Faction) {
  reviewLocal(b, f)
  if (!f.knowledge || !b.plant || b.status === 'abandoned') return
  const gear = (b.equipment ??= {})
  // All workplaces of a country record results and ask for quotes in the
  // same month. Small sites without trouble skip every other turn.
  const turn = countryTurn(f, w.day)
  const quoting =
    turn !== undefined &&
    (turn + Number(b.id.slice(1))) % (methodPeriod(b) / decisionMonths) === 0
  if (!b.businesses) return
  for (const name in b.businesses) {
    if (name === '研究所' || name === '大学' || isContractor(name)) continue
    const s = b.businesses[name]
    if (s.state === '閉鎖') {
      const learned = gear[name]?.procedures
      if (b.academy && learned && learned > 1) {
        const archive = (b.academy.archive ??= {})
        archive[name] = Math.max(archive[name] ?? 1, learned)
      }
      if (gear[name] !== undefined) delete gear[name]
      if (b.methodHistory?.[name] !== undefined) delete b.methodHistory[name]
      continue
    }
    if (s.state === '休止' || !s.rate) continue
    const x = (gear[name] ??= fresh(b, f))
    // Between turns only conversions already under way need attention.
    if (turn === undefined && !x.trial) continue
    // Fully modern machinery cannot bid for another generation. Retire
    // its quote inputs to bound late-game save size and monthly work.
    if (!x.trial && fullyUpgraded(name, x)) {
      if (b.methodHistory?.[name]) delete b.methodHistory[name]
      x.samples = x.head = 0
      x.offer = undefined
      x.reason = '全方式の更新完了'
      continue
    }
    const history = turn === undefined ? undefined : remember(x, s, b, name)
    let r = x.trial
    if (!r) {
      if (!quoting || !history) continue
      x.reason = quote(
        b,
        name,
        s,
        x,
        b.local?.levels ?? f.knowledge.levels,
        history,
      )
      if (!x.offer && b.local) {
        for (const t of methodGroups(name))
          if (b.local.levels[t] < f.tech[t]) {
            x.reason = '現地での技術移転待ち'
            break
          }
      }
      if (x.reason || !x.offer) continue
      r = x.offer
      if (
        f.knowledge.proof[r.branch] !== undefined &&
        r.level > f.tech[r.branch]
      ) {
        x.reason = '国家実証の完了待ち'
        continue
      }
    }
    installSection(w, b, name, s, x, r)
  }
}

function installSection(
  w: World,
  b: Base,
  name: string,
  s: Business,
  x: Equipment,
  r: Retrofit,
) {
  const dockOrder =
    name === '造船所' &&
    !!b.facilities[5]?.level &&
    (b.yardActivity?.quoted !== undefined || !!b.shipOrders?.length)
  // Equipment is bought section by section. Work without money, materials or
  // staff pauses and later resumes from the same point.
  const step = Math.min(workRate(b), r.duration - r.done)
  const share = step / r.duration
  const bill = r.cost * share
  if (
    dockOrder &&
    !b.blockade &&
    b.damage < 0.3 &&
    b.stock.energy > 0.22 * b.reserves.energy &&
    b.stock.metal > 0.15 * b.reserves.metal &&
    (s.reserves < bill || (s.arrears ?? 0) > 0 || !s.workers) &&
    (s.arrears ?? 0) < (branchFacts.capacity(s) ?? 0) * 2
  )
    sponsorYard(b, s, bill)
  // A retrofit may pause between sections. Keep one payroll for the
  // next shift in non-storable services, which have no inventory to sell.
  const wageBuffer = b.plots?.[name]?.item === -1 ? (s.payroll ?? 0) : 0
  if ((s.arrears ?? 0) > 0 || s.reserves < bill + wageBuffer) {
    x.reason = '未払賃金の解消・内部留保の確保待ち'
    return
  }
  x.reason = delay(b, s, r, share)
  if (x.reason) return
  b.stock.metal -= r.metal * share
  b.stock.energy -= r.power * share
  if (b.enterpriseStock) {
    b.enterpriseStock.shipped[1] += r.metal * share
    b.enterpriseStock.shipped[2] += r.power * share
  }
  s.reserves -= bill
  s.reinvested = (s.reinvested ?? 0) + bill
  x.trial = r
  x.offer = undefined
  r.done += step
  if (r.duration - r.done > 1e-9) {
    x.reason = r.pilot && r.done < 1 ? '実証試験中' : '設備改修中'
    return
  }
  x.levels[r.branch] = r.level
  // A completed controls retrofit replaces one generation of older tools.
  if (
    r.branch === 'automation' &&
    (processing(name) || offices.has(name) || name === '農場')
  ) {
    x.tools ??= 2
    if (x.tools < 5) x.tools++
  }
  x.commissioned = w.day
  x.reason = '設備更新完了'
  x.trial = undefined
  if (
    r.branch === 'shipbuilding' ||
    (name === '浄水施設' && r.branch === 'life' && b.kind === 'colony')
  )
    record(
      w,
      'development',
      b.name +
        'の' +
        name +
        'で' +
        levelName(r.branch, r.level) +
        'の設備が稼働',
      [b.ownerId, b.id],
      b.bodyId,
    )
}
