import type { engine } from '../wasm/engine'
import { basicName } from './basicCatalog'
import { resources } from './core'
import { factoryLayout, firstPlant } from './factories'
import { refiningInput } from './industry'
import { diggingAt } from './ore'
import type { District } from './regionalProduction'
import type { Base } from './types'

// Row in monthlyInvoices.zig, followed by the variable-length asset links,
// named charges and their original posting order. IDs 0..4 are utilities.
// A sixth name allows a separate habitat even when every facility differs.
const prefix = 33
const item = prefix + 6 * 3
const width = item + 40
export function invoiceWords(sites: number, factories: number, facilities: number) {
  return sites * (width + 12) + 3 * (factories + facilities)
}

function label(names: string[], name: string) {
  const id = names.indexOf(name)
  return id < 0 ? names.push(name) - 1 : id
}

export function prepareInvoices(
  sites: Base[],
  d: District | undefined,
  monthly: NonNullable<typeof engine>['production'],
) {
  let factories = 0, facilities = 0
  for (const b of sites) {
    factories += b.factories?.length ?? 0
    facilities += b.facilities.length
  }
  const data = monthly.allocate(invoiceWords(sites.length, factories, facilities))
  const labels: string[][] = []
  let cursor = width * sites.length
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], p = b.plant!, c = b.cycles, g = b.grid
    const at = j * width, names: string[] = []
    labels.push(names)
    // In a district the allocation already owns the complete journal.
    // A standalone site begins with day meters and recovered oxygen.
    const lots = d ? undefined : p.inputLots
    const words = lots?.length ?? 0
    data[at] = +(words <= item - prefix && words % 3 === 0)
    data[at + 2] = words
    if (lots && data[at]) data.set(lots, at + prefix)
    data[at + 7] = diggingAt(b, 1)
    data[at + 8] = refiningInput(b)
    data[at + 9] = c?.farmWater ?? 0
    data[at + 10] = c?.fuelWater ?? 0
    data[at + 11] = c?.waterPower ?? 0
    data[at + 12] = c?.farmPower ?? 0
    data[at + 13] = c?.fuelPower ?? 0
    data[at + 14] = g?.solar ?? 0
    data[at + 15] = g?.firm ?? 0
    data[at + 16] = g?.feed ?? 0
    data[at + 17] = g?.fuel ?? 0
    for (let i = 0; i < 5; i++) {
      names.push(basicName(b, i)!)
      data[at + 18 + i] = p.salePrice?.[i] || p.price[i]
      data[at + 23 + i] = b.maintenance?.[resources[i]] ?? 0
      data[at + 28 + i] = p.made[i]
    }
    data[at + 5] = label(names, b.habitat?.type ?? b.facilities[3].type)
    const layout = factoryLayout(b)
    for (let i = 0; i < layout.names.length; i++) {
      const out = layout.items[i]
      data[cursor++] = out >= firstPlant ? out : -1 - label(names, layout.names[i])
    }
    for (let i = 0; i < b.facilities.length; i++) {
      const name = i === 5 ? '造船所' : b.facilities[i]?.type
      data[cursor++] = label(names, name)
    }
    cursor += 2 * (6 + layout.names.length + b.facilities.length)
  }
  return {
    data,
    bills(b: Base, byItem: Float64Array): Record<string, number> | undefined {
      const j = sites.indexOf(b), at = j * width
      if (data[at] !== 2 || data[at + 3] !== (b.plant?.inputLots?.length ?? 0) ||
          data[at + 6] !== (b.repairs?.used ?? 0)) return
      const result: Record<string, number> = Object.create(null)
      const start = data[at + 1], end = start + data[at + 4]
      const order = 6 + (b.factories?.length ?? 0) + b.facilities.length
      for (let k = start; k < end; k++) {
        const id = data[k + order]
        result[labels[j][id]] = data[start + id]
      }
      byItem.set(data.subarray(at + item, at + width))
      return result
    },
  }
}
