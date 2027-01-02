// Read-only workplace definitions. They must be available without loading
// any of the economy, credit or employment simulation modules.
import data from '../data/economy.json'
import { miningFacilities } from './mining'
import type { Tech } from './types'

// The first five equipment slots make the five resources, one each. All other
// goods come from the single-product plants listed below.
export const civilian = Object.values(data.resources).map(
  (resource) => resource.facility,
)
const utilities: Record<string, readonly number[]> = {}
for (let i = 0; i < civilian.length; i++) {
  utilities[civilian[i]] = [i]
  utilities[miningFacilities[i]] = i === 3 ? [] : [i]
}
const empty: readonly number[] = []
export function basicItems(name: string): readonly number[] {
  return utilities[name] ?? empty
}

// Product indices are persistent save-file IDs. Every product from 5 up has
// one kind of plant, and every plant makes one product.
export const firstPlant = 5
export const firstFactory = 15
export const names = [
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
export const lines: Record<string, readonly number[]> = {}
for (let k = 0; k < names.length; k++) lines[names[k]] = [k + firstPlant]

export function factoryItems(name: string): readonly number[] {
  return lines[name] ?? basicItems(name)
}

// A fee is carved out of an actual payment. Local contractors still receive
// their costs and excess earnings through the original beneficiary account.
// They have no payroll of their own: the crews are already paid by the site.
export const contractors = [
  '住宅管理',
  '貨物輸送',
  '建設',
  '受託研究',
  '軌道運営',
  '宇宙輸送',
] as const
export type Contractor = (typeof contractors)[number]
const providers = new Set<string>(contractors)
export const isContractor = (name: string) => providers.has(name)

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

// Product identity and the ordered set of retrofit branches are fixed by
// the catalogue. Never store equipment, quotes or national levels here.
type Method = { groups: Tech[]; item?: number; excluded: boolean }
const catalogue = new Map<string, Method>()
export function method(name: string) {
  let entry = catalogue.get(name)
  if (!entry) {
    entry = {
      groups: methodGroups(name),
      item: factoryItems(name)[0],
      excluded: name === '研究所' || name === '大学' || isContractor(name),
    }
    if (catalogue.size < 256) catalogue.set(name, entry)
  }
  return entry
}
