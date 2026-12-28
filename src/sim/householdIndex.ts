import type { World } from './types'

// Fixed expenditure weights, independent of current sales and rationing.
// Missing quotes inherit the local goods index, preserving coverage in old saves.
const weights = {
  医療: 22,
  介護: 9,
  保育: 5,
  '教育・職業訓練': 16,
  情報通信: 11,
  '商業・生活支援': 22,
  '旅客・観光': 9,
  '金融・保険': 6,
}
const names = Object.keys(weights) as (keyof typeof weights)[]
export function householdIndex(w: World, off = false) {
  let goods = 0,
    broad = 0,
    people = 0
  for (const id in w.bases) {
    const b = w.bases[id],
      a = b.accounts
    if (
      !a?.residents ||
      !a.cpi ||
      b.unmanned ||
      b.status === 'abandoned' ||
      (off && b.bodyId === 'earth')
    )
      continue
    let services = 0
    for (let i = 0; i < names.length; i++) {
      const name = names[i],
        m = b.serviceMarket?.[name],
        base = w.serviceBasePrices?.[i]
      services +=
        weights[name] *
        (m && m.price > 0 && base
          ? m.price / (base * (m.quality ?? 1))
          : a.cpi / 100)
    }
    const rent = b.housing?.rent ? (100 * b.housing.rent) / 0.008 : a.cpi
    people += a.residents
    goods += a.cpi * a.residents
    broad += (0.4 * a.cpi + 0.4 * services + 0.2 * rent) * a.residents
  }
  return people ? { goods: goods / people, broad: broad / people } : undefined
}
