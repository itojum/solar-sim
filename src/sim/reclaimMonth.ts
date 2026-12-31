import * as jobFields from './workplaceColumns'
import { initializeCosts } from './costing'
import { products } from './products'
import type { Base } from './types'

// A sorting shift uses copper, then resin. Alloy recovery takes the
// remaining energy. Keep both local power and the metered plant balance.
const items = [9, 18, 1]
const header = 30
const width = 10

export function reclaimMonth(sites: Base[]) {
  const rows: number[] = []
  const positions = new Map<
    Base,
    {
      energy: number
      used: number
      inputs: number
      localEnergy: number
      copper: number
      metal: number
    }
  >()
  const retired: Base[] = []
  for (const b of sites) {
    const n = b.households?.retiredGoods
    if (!n) continue
    retired.push(b)
    const p = b.plant
    if (!p) {
      // Even an unstaffed site without a plant consumes the retirement once.
      const first = rows.length
      rows.length += header + items.length * width
      rows.fill(0, first)
      continue
    }
    const at = rows.length
    positions.set(b, {
      energy: at + 6,
      used: at + 7,
      inputs: at + 8,
      localEnergy: at + 5,
      copper: at + header,
      metal: at + header + 2 * width,
    })
    const shop = b.businesses?.電子部品工場
    rows.push(
      n,
      +(!!b.population && !b.unmanned && b.status !== 'abandoned'),
      +(b.kind === 'colony'),
      b.reserves.metal,
      b.reserves.energy,
      b.stock.energy,
      p.stock[2],
      p.used[2],
      p.inputs[2],
      jobFields.workers(shop) ?? 0,
      shop?.rate ?? 0,
      jobFields.trainedLimit(shop) ?? Infinity,
      jobFields.strike(shop) ?? 0,
      jobFields.wage(shop) ?? 0,
      +(jobFields.state(shop) === '閉鎖' || jobFields.state(shop) === '休止' || !!shop?.arrears),
      b.equipment?.電子部品工場?.levels.navigation ?? 1,
      p.made[24],
      p.available?.[24] ?? 0,
      p.unitCost?.[2] ?? p.price[2],
      products[2].price,
      +!!p.unitCost,
      +!!p.embeddedFreight,
      p.quality?.[18] ?? 1,
      p.deliveries?.[1]?.share ?? 0,
      p.deliveries?.[1]?.net ?? 0,
      0,
      0,
      0,
      0,
      0,
    )
    for (const i of items)
      rows.push(
        i === 1 ? b.stock.metal : p.stock[i],
        p.target[i],
        p.price[i],
        products[i].price,
        p.unitCost?.[i] ?? 0,
        p.embeddedFreight?.[i] ?? 0,
        p.stockFreight?.[i] ?? 0,
        0,
        0,
        0,
      )
  }
  function post(data: Float64Array) {
    let at = 0
    for (const b of retired) {
      const h = b.households!,
        p = b.plant
      h.retiredGoods = 0
      if (!p) {
        at += header + items.length * width
        continue
      }
      if (data[at + 25]) {
        b.stock.energy = data[at + 5]
        p.stock[2] = data[at + 6]
        p.used[2] = data[at + 7]
        p.inputs[2] = data[at + 8]
      }
      let k = at + header
      for (const i of items) {
        const q = data[k + 7]
        if (q > 0) {
          ;(p.inputLots ??= []).push(i, 2, data[k + 8])
          if (i === 18)
            (p.quality ??= Array(p.stock.length).fill(1))[i] = data[at + 22]
          p.stock[i] = data[k]
          if (i === 1) b.stock.metal = data[k]
          if (data[k + 9]) {
            // Old saves only acquire missing cost rows on an actual receipt.
            initializeCosts(p)
            const delivery = i === 1 && p.deliveries?.[i]
            if (delivery) {
              delivery.share = data[at + 23]
              delivery.net = data[at + 24]
            }
            p.unitCost![i] = data[k + 4]
            p.embeddedFreight![i] = data[k + 5]
            ;(p.stockFreight ??= Array(p.price.length).fill(0))[i] = data[k + 6]
          }
        }
        k += width
      }
      if (data[at + 26])
        h.secondary = {
          copper: data[at + header + 7],
          resin: data[at + header + width + 7],
          shifts: data[at + 27],
          cost: data[at + 28],
          value: data[at + 29],
        }
      const metal = data[at + header + 2 * width + 7]
      if (metal > 0) h.recoveredMetal = metal
      at = k
    }
  }
  return { rows, positions, post }
}
