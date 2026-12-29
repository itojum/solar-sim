import type { Plant } from '../sim/accounts'
import type { Base } from '../sim/types'
import type { Region } from './engine'

// Only the Node experiment installs these views. JSON snapshots must retain
// the same array shape, including rows obtained through slice().
class LedgerRow extends Float64Array {
  toJSON() {
    return Array.from(this)
  }
}

const keys = [
  'stock',
  'price',
  'used',
  'inputs',
  'unitCost',
  'embeddedFreight',
  'stockFreight',
  'forecast',
] as const

function views(block: Region) {
  const p = block.production
  const columns = [
    p.stock,
    p.price,
    p.used,
    p.inputs,
    p.unitCost,
    p.embedded,
    p.freight,
    block.demand.estimate,
  ]
  return columns.map(
    (c) => new LedgerRow(c.buffer as ArrayBuffer, c.byteOffset, c.length),
  )
}

type Slot = {
  plant: Plant
  sites: Base[]
  rows: LedgerRow[]
  opening: Float64Array
}

export function residentLedger() {
  const slots: (Slot | undefined)[] = []
  let loads = 0,
    hits = 0,
    releases = 0
  function release(i: number) {
    const slot = slots[i]
    if (!slot) return
    for (const [j, key] of keys.entries()) {
      const row = slot.plant[key]
      if (Object.is(row, slot.rows[j])) slot.plant[key] = Array.from(row!)
    }
    slots[i] = undefined
    releases++
  }
  function clear() {
    for (let i = 0; i < slots.length; i++) release(i)
    slots.length = 0
  }
  return {
    clear,
    get stats() {
      return { loads, hits, releases }
    },
    // Resolve moves before reusing ANY slot, including swaps and district splits.
    align(areas: Base[][]) {
      for (let i = 0; i < slots.length; i++) {
        const old = slots[i]?.sites
        const sites = areas[i]
        if (
          old &&
          (old.length !== sites?.length ||
            old.some((site, j) => site !== sites[j]))
        )
          release(i)
      }
      slots.length = areas.length
    },
    bind(index: number, sites: Base[], plant: Plant, block: Region) {
      let slot = slots[index]
      if (slot && slot.plant !== plant) {
        release(index)
        slot = undefined
      }
      if (!slot) {
        slot = slots[index] = {
          plant,
          sites,
          rows: views(block),
          opening: new Float64Array(40),
        }
      }
      for (const [j, key] of keys.entries()) {
        const row = plant[key]
        const view = slot.rows[j]
        if (Object.is(row, view)) {
          hits++
          continue
        }
        if (!row && key === 'stockFreight') {
          view.fill(-1)
          continue
        }
        if (row?.length !== view.length)
          throw new Error('常駐対象の列長が不正です ' + key)
        view.set(row)
        // Plant is also used outside this experiment and declares number[].
        // Keep the typed-array substitution local to these fixed-width rows.
        plant[key] = view as unknown as number[]
        loads++
      }
      // Quality is blended against the stock before production, after decay.
      slot.opening.set(plant.stock)
      return slot.opening
    },
  }
}
export type ResidentLedger = ReturnType<typeof residentLedger>
