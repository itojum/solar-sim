import { basicName } from '../sim/basicCatalog'
import { factoryFor } from '../sim/factories'
import { factoryDelay } from '../sim/industrialPolicy'
import { products, productionRestriction } from '../sim/products'
import type { Base, Faction } from '../sim/types'

export function facilityFor(b: Base, i: number) {
  if (i === 3 && b.unmanned) return undefined
  return factoryFor(i) ?? basicName(b, i)
}

export function installation(b: Base, name?: string, f?: Faction) {
  if (!name) return '対象外'
  if (b.facilities.some((site) => site.type === name && site.level > 0))
    return '設置済み'
  if (b.construction?.name === name) return '建設中'
  if (b.factories?.includes(name)) return '設置済み'
  if (b.factoryProject?.name === name)
    return f && factoryDelay(b, f) ? '工事中断' : '建設中'
  if (b.businesses?.[name]?.state === '閉鎖') return '閉鎖'
  return b.factories ? '未設置' : '未記録'
}

export function itemCondition(b: Base, f: Faction, i: number) {
  const factory = facilityFor(b, i)
  const state = installation(b, factory, f)
  const reason = productionRestriction(b, f, i)
  const made = b.plant?.made[i]
  // Eligibility is evaluated now. A newly blocked facility may still have
  // nonzero output from the most recent completed production cycle.
  const activity =
    made == null
      ? '未集計'
      : made > 0
        ? '稼働実績あり'
        : b.plant?.halted?.[i]
          ? '生産停止'
          : '生産実績なし'
  return { i, name: products[i].name, factory, state, reason, made, activity }
}
