import { installedTech } from './methods'
import { products } from './products'
import type { Base, Faction } from './types'

// Cold storage slows decay with life-support technology. Without power or in
// a damaged store it speeds up. Shared by every perishable product.
function cooled(b: Base, f: Faction) {
  return 1 / (1 + 0.17 * (installedTech(b, 0, f).life - 1))
}
export function storageDecay(b: Base, f: Faction) {
  return (b.stock.energy > 0 ? cooled(b, f) : 2) * (1 + b.damage)
}

// Food is eaten and harvested daily, so its monthly rate is spread over 30
// days. Reviewed with the other monthly rates, then applied by economy().
export function foodDecay(b: Base, f: Faction) {
  if (b.unmanned) return 0
  const month = Math.min(0.9, products[3].spoilage * storageDecay(b, f))
  return 1 - (1 - month) ** (1 / 30)
}

// Days of use worth keeping. Holding D days of food costs D x decay of a day's
// use every day. Accept that loss up to a fifth of consumption in a city and
// two fifths where the next supply ship can be years away. Better cold storage
// therefore buys a longer reserve, never beyond the other basic goods.
export function foodDays(b: Base, f: Faction) {
  const city = b.kind === 'city'
  const daily = (products[3].spoilage * cooled(b, f)) / 30
  return Math.min(city ? 270 : 960, (city ? 0.2 : 0.4) / daily)
}

// Oldest food first: a store S eaten at `use` a day and decaying at rate k
// follows S' = -kS - use when no new food arrives. The food still there on
// the last day is the oldest that can be eaten at all.
export function foodOutlook(stock: number, use: number, decay: number) {
  if (!(stock > 0)) return { days: 0, lost: 0 }
  if (!(use > 0)) return { days: Infinity, lost: decay > 0 ? stock : 0 }
  const k = -Math.log1p(-decay)
  if (!(k > 0)) return { days: stock / use, lost: 0 }
  const days = Math.log1p((k * stock) / use) / k
  return { days, lost: Math.max(0, stock - use * days) }
}
