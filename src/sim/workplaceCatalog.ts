// Read-only workplace definitions. They must be available without loading
// any of the economy, credit or employment simulation modules.
import data from '../data/economy.json'
import { miningFacilities } from './mining'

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
