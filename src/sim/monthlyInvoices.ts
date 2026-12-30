import type { engine } from '../wasm/engine'
import { basicName } from './basicCatalog'
import { resources } from './core'
import { factoryLayout, firstPlant } from './factories'
import { dome } from './habitat'
import { refiningInput } from './industry'
import { diggingAt } from './ore'
import type { BasicAccounts } from './monthlyBasics'
import type { District } from './regionalProduction'
import type { Base } from './types'

// Row in monthlyInvoices.zig, followed by the variable-length asset links,
// named charges and their original posting order. IDs 0..4 are utilities.
// A sixth name allows a separate habitat even when every facility differs.
const prefix = 33
const item = prefix + 6 * 3
const width = item + 40
const head = 5 + 40
export function invoiceWords(sites: number, factories: number, facilities: number, districts = sites) {
  const labels = 6 * sites + factories + facilities
  const district = districts ? head * districts + sites + 3 * labels : 0
  return sites * width + factories + facilities + 2 * labels + district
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
  const data = monthly.allocate(invoiceWords(sites.length, factories, facilities, d ? 1 : 0))
  const labels: string[][] = []
  const combined: string[] = []
  const slots = 6 * sites.length + factories + facilities
  const first = d ? head + sites.length + 2 * slots : 0
  let cursor = first + width * sites.length
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], p = b.plant!, c = b.cycles, g = b.grid
    const at = first + j * width, names: string[] = []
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
    const room = 6 + layout.names.length + b.facilities.length
    cursor += 2 * room
    if (d) {
      // Do not conflate equipment and housing merely because their slot
      // numbers are equal across two towns. Identify the owner by name.
      for (let i = 0; i < names.length; i++) data[cursor + i] = label(combined, names[i])
      cursor += room
    }
  }
  if (d) {
    data[0] = 3
    data[1] = slots
    data[2] = combined.indexOf(dome)
  }
  function current(b: Base, at: number) {
    return data[at] === 2 && data[at + 3] === (b.plant?.inputLots?.length ?? 0) &&
      data[at + 6] === (b.repairs?.used ?? 0)
  }
  function read(names: string[], start: number, count: number, stride: number) {
    const result: Record<string, number> = Object.create(null)
    for (let i = 0; i < count; i++) {
      const id = data[start + stride + i]
      result[names[id]] = data[start + id]
    }
    return result
  }
  return {
    data,
    // Named bills are local for a standalone site and district-wide for
    // a pooled buyer. Their label index is unrelated to the facility slot.
    yard: (d ? combined : labels[0])?.indexOf('造船所') ?? -1,
    basics: undefined as BasicAccounts | undefined,
    namedBill(name: string) {
      return (d ? combined : labels[0])?.indexOf(name) ?? -1
    },
    district(members: Base[], byItem: Float64Array) {
      if (!d || data[0] !== 4 || members.length !== sites.length) return
      for (let j = 0; j < sites.length; j++) {
        if (members[j] !== sites[j] || !current(members[j], first + j * width)) return
      }
      byItem.set(data.subarray(5, head))
      return {
        bills: read(combined, head + sites.length, data[4], slots),
        used: data[3],
        homes: data.subarray(head, head + sites.length),
      }
    },
    bills(b: Base, byItem: Float64Array): Record<string, number> | undefined {
      const j = sites.indexOf(b), at = first + j * width
      if (j < 0 || !current(b, at)) return
      const order = 6 + (b.factories?.length ?? 0) + b.facilities.length
      byItem.set(data.subarray(at + item, at + width))
      return read(labels[j], data[at + 1], data[at + 4], order)
    },
  }
}
