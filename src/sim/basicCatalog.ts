import { laborEfficiency } from './staffingFactor'
import data from '../data/economy.json'
import { miningFacilities } from './mining'
import type { Base } from './types'

// The first five equipment slots are shared by crewed and robotic sites.
// Save-file commodity IDs 5–14 use the same equipment as their host resource.
const civilian = Object.values(data.resources).map(
  (resource) => resource.facility,
)
const lines = [[0, 5, 6], [1, 7, 8, 9, 10, 11, 12, 13], [2], [3], [4, 14]]
const catalogue: Record<string, readonly number[]> = {}
const slot = new Uint8Array(15)
for (let i = 0; i < lines.length; i++) {
  catalogue[civilian[i]] = lines[i]
  catalogue[miningFacilities[i]] = i === 3 ? [] : lines[i]
  for (const item of lines[i]) slot[item] = i
}
const empty: readonly number[] = []
export function basicItems(name: string): readonly number[] {
  return catalogue[name] ?? empty
}
export function basicSlot(i: number) {
  return slot[i]
}
export function basicName(b: Base, i: number) {
  return (b.unmanned ? miningFacilities : civilian)[slot[i]]
}

// Operating schedule only. Damage and weather apply to physical throughput
// separately, so a damaged plant is never penalized twice.
export function basicRate(b: Base, i: number) {
  if (
    i < 0 ||
    i >= slot.length ||
    b.status === 'abandoned' ||
    (i === 3 && b.unmanned)
  )
    return 0
  const facility = b.facilities[slot[i]]
  if (!facility?.level || facility.type !== basicName(b, i)) return 0
  const shop = b.businesses?.[facility.type]
  if (!shop) return 1
  if (shop.state === '休止' || shop.state === '閉鎖') return 0
  return Math.min(1, Math.max(0, shop.rate)) * laborEfficiency(b, facility.type)
}
