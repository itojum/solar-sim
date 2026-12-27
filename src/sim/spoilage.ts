import { installedTech } from './methods'
import { rations } from './materialId'
import type { Base, Faction } from './types'

// Cold storage slows decay with life-support technology. Without power or in
// a damaged store it speeds up. Shared by every perishable made in a factory.
export function storageDecay(b: Base, f: Faction) {
  const cooled = 1 / (1 + 0.17 * (installedTech(b, 0, f).life - 1))
  const shortage = 1 - (b.infrastructure?.coverage ?? 1)
  return (b.stock.energy > 0 ? cooled * (1 + shortage) : 2) * (1 + b.damage)
}

// Food keeps for this many days after the harvest.
export const shelfLife = 365
// Use a local expiry horizon only in storage. Time in transit has its own loss.
export const localShelfLife = (b: Base) =>
  shelfLife * (0.75 + 0.25 * (b.infrastructure?.coverage ?? 1))
// Days of present use that a base tries to keep in store as fresh food.
export const storeDays = (b: Base) => (b.kind === 'city' ? 270 : shelfLife)
// A base outside the big cities keeps this many days of preserved food for
// the days on which its fresh food has run out.
export const pantryDays = 30

// The store is assumed to hold equal amounts of every age up to the shelf
// life. Each day its oldest layer is due. Residents and food factories use
// that first, and whatever they leave of it is thrown away. So a store
// that is used up within the shelf life loses nothing, and a steady surplus
// is lost in full.
export const expired = (stock: number, use: number, days = shelfLife) =>
  Math.min(stock, Math.max(0, stock / days - use))

// Daily use of fresh food by residents and by the food factories.
export function foodUse(b: Base) {
  if (b.unmanned) return 0
  const eaten = Math.max(0, b.normalFood - b.balance.food)
  return eaten + (b.plant?.inputs[3] ?? 0) / 30
}

// How long the fresh food lasts without new harvests, and how much is lost.
export function foodOutlook(stock: number, use: number, days = shelfLife) {
  if (!(stock > 0)) return { days: 0, lost: 0 }
  if (!(use > 0)) return { days, lost: stock }
  return {
    days: Math.min(days, stock / use),
    lost: Math.max(0, stock - use * days),
  }
}

export const pantry = (b: Base) => b.plant?.stock[rations] ?? 0
// Preserved food and daily use of fresh food, for the inspector.
export const larder = (b: Base) =>
  b.larder ?? { kept: pantry(b), use: foodUse(b) }
// Fresh and preserved food against the wanted store.
export function foodCover(b: Base) {
  if (b.unmanned) return 1
  return Math.min(1, (b.stock.food + pantry(b)) / Math.max(1, b.reserves.food))
}
// Room for preserved food sent by a government, in units.
export const pantryRoom = (b: Base) =>
  Math.max(0, b.reserves.food - b.stock.food - pantry(b))
