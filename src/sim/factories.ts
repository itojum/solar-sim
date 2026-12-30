import { efficiencyGrade, matchingEfficiency } from '../data/efficiency'
import { localTech } from './localTech'
import { services } from './services'
import { basicItems, basicName } from './basicCatalog'
import { installed } from './industry'
import { normal, products, siteRestriction } from './products'
import type { Base, Faction } from './types'
import type { Workplace } from './workplaces'

// Product indices are persistent save-file IDs. Every product from 5 up has
// one kind of plant, and every plant makes one product.
export const firstPlant = 5
export const firstFactory = 15
const names = [
  '酸素プラント',
  '窒素プラント',
  '炭素鉱山',
  'ケイ石鉱山',
  '銅鉱山',
  'チタン鉱山',
  '希土類鉱山',
  'リン鉱山',
  'ウラン鉱山',
  '炭化水素採取場',
  '製鋼所',
  'アルミ合金工場',
  'ガラス工場',
  '樹脂工場',
  '化学薬品工場',
  '肥料工場',
  '半導体工場',
  '蓄電池工場',
  '太陽電池工場',
  '電子部品工場',
  '精密機械工場',
  'ロボット工場',
  '生命維持装置工場',
  '医薬品工場',
  '紡績工場',
  '縫製工場',
  '食品工場',
  '家庭用品工場',
  '建材工場',
  '推進器工場',
  '船体部材工場',
  '航法装置工場',
  '兵器工場',
  '弾薬工場',
  '核燃料工場',
]
export const kiln = '建材工場'
const oxygen = names[0]
const lines: Record<string, readonly number[]> = {}
for (let k = 0; k < names.length; k++) lines[names[k]] = [k + firstPlant]

export function factoryFor(i: number): string | undefined {
  return names[i - firstPlant]
}
export function mineProduct(i: number) {
  return i >= 7 && i <= 13
}
/** The one kind of facility that makes product i at this site. */
export function facilityName(b: Base, i: number): string | undefined {
  return i < firstPlant ? basicName(b, i) : names[i - firstPlant]
}
export function factoryItems(name: string): readonly number[] {
  return lines[name] ?? basicItems(name)
}

// Plant cost follows the six-tenths rule of process engineering: a line with
// twice the standard output costs about 1.5 times as much. One unit is the
// average of the thirteen multi-product factories of earlier versions, so the
// factories of a complete industry add up to the same land and upkeep.
let sizes: Record<string, number> | undefined
export function plantSize(name: string) {
  if (!sizes) {
    const raw = names.map((_, k) => {
      const i = k + firstPlant
      return (normal[i] * products[i].price) ** 0.6
    })
    let total = 0
    for (let k = firstFactory - firstPlant; k < raw.length; k++) total += raw[k]
    sizes = {}
    for (let k = 0; k < raw.length; k++) sizes[names[k]] = (13 * raw[k]) / total
  }
  return sizes[name] ?? 1
}
// The validated roster already tracks replacements and refreshes its
// gear and plot references each closing. All factory products have one
// unique producer name. Index the rows themselves so those links stay live.
type Producers = (Workplace | undefined)[]
const producers = new WeakMap<readonly Workplace[], Producers>()
export function factorySites(rows: readonly Workplace[]) {
  let sites = producers.get(rows)
  if (sites) return sites
  sites = Array<Workplace | undefined>(40).fill(undefined)
  for (const row of rows) {
    const i = lines[row.name]?.[0]
    if (i !== undefined) sites[i] = row
  }
  producers.set(rows, sites)
  return sites
}

// Replacement orders, project reviews and processing inquiries inspect
// the same factories. Preserve their installed order and the independent
// sum of occupied land, rebuilding both on any membership/order change.
type Layout = {
  names: string[]
  items: number[]
  sizes: number[]
  lots: number
  total: number
  installed: Uint8Array
}
const layouts = new WeakMap<Base, Layout>()
export function factoryLayout(b: Base) {
  const names = b.factories ?? []
  const prior = layouts.get(b)
  if (prior && names.length === prior.names.length) {
    let j = 0
    while (j < names.length && names[j] === prior.names[j]) j++
    if (j === names.length) return prior
  }
  const items: number[] = [], sizes: number[] = []
  const installed = new Uint8Array(40)
  let total = 0, lots = 0
  for (const name of names) {
    // Each factory has one product. Jobs without a product have no line.
    const i = factoryItems(name)[0] ?? -1
    items.push(i)
    if (i >= 5) installed[i] = 1
    const size = plantSize(name)
    sizes.push(size)
    total += size
    if (i >= firstFactory) lots += size
  }
  const result = { names: names.slice(), items, sizes, total, lots, installed }
  layouts.set(b, result)
  return result
}

// Mines and gas plants stand on the deposit, outside the factory district.
const onSite = (name: string) => (lines[name]?.[0] ?? 0) < firstFactory
export function landUsed(
  b: Base,
  planned: { name: string }[] = [],
  occupied = factoryLayout(b).lots,
) {
  let used = occupied
  for (const { name } of planned) if (!onSite(name)) used += plantSize(name)
  return used
}
export function factorySlots(b: Base, f: Faction) {
  if (b.kind === 'station') return 0
  if (b.kind === 'city') return 13
  if (b.unmanned)
    return localTech(b, f).automation >= matchingEfficiency[5] ? 2 : 1
  const scale = Math.min(installed(b), b.population / 500)
  return Math.min(
    8,
    Math.floor(
      Math.log2(1 + scale * 2) +
        efficiencyGrade(localTech(b, f).automation) * 0.25,
    ),
  )
}
export const hasLand = (
  b: Base,
  f: Faction,
  name: string,
  planned?: { name: string }[],
) => onSite(name) || landUsed(b, planned) < factorySlots(b, f)

/** Residents off Earth breathe what this plant makes. It cannot be let go. */
export function lifeSupport(b: Base, name: string) {
  return name === oxygen && !b.unmanned && b.bodyId !== 'earth'
}

export function registerFactories(b: Base, f: Faction) {
  if (b.factories) return
  if (b.kind === 'city') {
    // No city opens with both a munitions industry and a fuel rod plant.
    const armed = Number(b.id.slice(1)) % 2 === 0
    b.factories = names.filter((_, k) => {
      const i = k + firstPlant
      return !siteRestriction(b, f, i) && (i < 37 || i < 39 === armed)
    })
    return
  }
  const made = (name: string) => b.plant?.made[lines[name][0]] ?? 0
  const running = names
    .filter((name) => made(name) > 0)
    .sort((a, c) => made(c) - made(a))
  b.factories = []
  for (const name of running) if (hasLand(b, f, name)) b.factories.push(name)
  // The founding expedition brings its own air supply.
  if (!b.unmanned && !b.factories.includes(oxygen)) b.factories.push(oxygen)
}
export function enterprises(b: Base, names: string[] = []): string[] {
  names.length = 0
  for (let i = 0; i < b.facilities.length; i++) {
    const site = b.facilities[i]
    if (i !== 5 && site?.level > 0) names.push(site.type)
  }
  if (b.factories) for (const name of b.factories) names.push(name)
  if (b.facilities[5]?.level) names.push('造船所')
  if (!b.unmanned && b.population > 0 && b.status !== 'abandoned') {
    if (b.office?.posts) names.push('商社')
    if (b.businessOffice?.demand || b.businesses?.オフィス)
      names.push('オフィス')
    if (b.academy?.active) names.push('大学', '研究所')
    for (const name of services)
      if (
        (b.serviceDemand ?? 0) > 0 ||
        b.businesses?.[name] ||
        (name === '医療' && b.insurance?.coverage)
      )
        names.push(name)
  }
  return names
}
