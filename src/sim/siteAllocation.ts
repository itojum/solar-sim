import { resources } from './core'
import { rations } from './materialId'
import { numericRow } from './numericRows'
import { powerRatio } from './operatorMode'
import { firstPlant, names } from './workplaceCatalog'
import type { District } from './regionalProduction'

// The same five basic stores are protected in both closing paths.
export const minimumStock = 0.45

// Header and Site mirror wasm/siteAllocation.zig. Store the journals together
// after all fixed rows. Only actual postings touch this part of the buffer.
const goods = 40
const width = 8 + 13 * goods
const maxPairs = goods * (goods + 1)
export const allocationRegionWords = 12 + 4 * goods
// At most five daily meters, oxygen recovery, the recipes (including oxygen), and fertilizer.
export const allocationSiteWords = width + 3 * (maxPairs + 7)

export function siteWords(d: District, pairs = maxPairs) {
  return allocationRegionWords + (width + 3 * (pairs + 7)) * d.sites.length
}

// Bind only the transient district. No view of the Wasm arena is kept in a
// plant, a saved world, or the inventory of a later closing.
export function prepareSites(d: District, data: Float64Array) {
  const { sites, market } = d
  const p = market.plant!
  data[0] = sites.length
  data[1] = minimumStock
  data[2] = market.population
  data[3] = p.rations ?? 0
  data[4] = rations
  data[5] = 0
  data.set(d.exposed, 6)
  data.set(d.openingStock, 11)
  data.set(d.powerRatio, 51)
  data.set(d.capacity, 91)
  for (let i = 0; i < goods; i++) data[131 + i] = p.unpaid?.[i] ?? 0
  // recoverOxygen posts its power charge before the ordinary recipes.
  // The daily meters (output 1) already belong to each individual site.
  const lots = p.inputLots!
  const last = lots.length - 3
  data[171] = lots[last] === 5 && lots[last + 1] === 2 ? lots[last + 2] : 0
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], q = b.plant!
    const start = allocationRegionWords + width * j, at = start + 8
    data[start] = b.population
    data[start + 1] = q.rations ?? 0
    data.set(q.stock, at)
    // The daily meters, not the combined plant, own the basic quantities.
    for (let i = 0; i < 5; i++) {
      const resource = resources[i]
      data[start + 3 + i] = b.reserves[resource]
      data[at + i] = b.stock[resource]
      data[at + 40 + i] = q.used[i]
      data[at + 80 + i] = q.inputs[i]
    }
    data.set(d.output[j], at + 120)
    for (let i = 15; i < goods; i++)
      if (d.powerRatio[i])
        data[at + 160 + i] = powerRatio(b.plots?.[names[i - firstPlant]])
  }
  d.allocation = data
}

export function postSites(d: District, data: Float64Array) {
  const { sites, market } = d, p = market.plant!
  if (data[5] !== 1 || data[0] !== sites.length)
    throw new Error('地域別の生産配分が完了していません')
  let journal = allocationRegionWords + sites.length * width
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], q = b.plant!
    const start = allocationRegionWords + width * j, at = start + 8
    const lots = (q.inputLots ??= [])
    const length = data[start + 2]
    for (let k = 0; k < length; k++) lots[k] = data[journal++]
    lots.length = length
    const trend = (q.useTrend ??= numericRow(goods)),
      forecast = (q.forecast ??= numericRow(goods)),
      unpaid = (q.unpaid ??= numericRow(goods)),
      spoiled = (q.spoiled ??= numericRow(goods)),
      plan = (q.plan ??= numericRow(goods)),
      available = (q.available ??= numericRow(goods))
    for (let i = 0; i < goods; i++) {
      const k = at + i
      q.stock[i] = data[k]
      q.used[i] = data[k + 40]
      q.inputs[i] = data[k + 80]
      trend[i] = data[k + 400]
      forecast[i] = data[k + 440]
      unpaid[i] = data[k + 480]
      if (i < 5) {
        b.stock[resources[i]] = data[k]
        continue
      }
      q.made[i] = data[k + 200]
      // finishProduction also posts spoilage from the dock stores, in site
      // order. Apply the exact ownership fraction after all four are in.
      spoiled[i] = (p.spoiled?.[i] ?? 0) * data[k + 240]
      q.target[i] = data[k + 280]
      plan[i] = data[k + 320]
      available[i] = data[k + 360]
    }
  }
}
