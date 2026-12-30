import type { World } from '../sim/types'
import type { ResidentLedger } from './resident'

import { liveWorld } from './live'
const capacity = 40
const priceFields = [
  'base',
  'cost',
  'basis',
  'stockRatio',
  'ownRatio',
  'shortage',
  'anchor',
  'pressure',
  'ownPressure',
] as const

const demandFields = [
  'baseline',
  'observed',
  'previous',
  'committed',
  'replacements',
  'minimum',
  'months',
  'pantry',
  'cargo',
  'trend',
  'estimate',
  'target',
] as const
const costFields = [
  'enabled',
  'price',
  'materials',
  'energy',
  'digging',
  'level',
  'grade',
  'payrollRate',
  'paid',
  'unmanned',
  'damage',
  'maintenancePaid',
  'hazard',
  'cluster',
  'spoilage',
  'total',
] as const

const productionFields = [
  'stock',
  'used',
  'inputs',
  'price',
  'previousCost',
  'unitCost',
  'freight',
  'embedded',
  'costFreight',
  'reserved',
  'supply',
  'floor',
  'decay',
  'exFreight',
  'rate',
  'location',
  'throughputBase',
  'clusterFactor',
  'setup',
  'cash',
  'limited',
  'orders',
  'exports',
  'recipeEnd',
  'available',
  'plan',
  'halted',
  'made',
  'spoiled',
  'purchased',
] as const
const parameters = [
  'isDistrict',
  'recovery',
  'spillover',
  'spare',
  'repairLimit',
  'emergencyLimit',
  'emergencyMade',
  'dockStart',
  'dockCount',
] as const

const closingFields = [
  'publicBid',
  'retail',
  'domestic',
  'netback',
  'filled',
  'next',
] as const
// Scalar order follows Market in clearing.zig. The first seven are input only.
const closingValues = 23
const residentColumns = 5
// Expansion flag followed by the five non-recipe needs, after opening.
const orderInputs = 6
// Each market owns consecutive slices of the same monthly arena.
const sectionCount = 24

function region(buffer: ArrayBuffer, position: number, clearMarkets: boolean) {
  function columns<T extends string>(fields: readonly T[]) {
    const values = {} as Record<T, Float64Array>
    for (const key of fields) {
      values[key] = new Float64Array(buffer, position, capacity)
      position += capacity * 8
    }
    return values
  }
  const demand = columns(demandFields)
  const costs = columns(costFields)
  const prices = columns(priceFields)
  const production = columns(productionFields)
  const params = new Float64Array(buffer, position, parameters.length)
  position += params.byteLength
  const clearing = clearMarkets
    ? {
        ...columns(closingFields),
        values: new Float64Array(buffer, position, closingValues),
        sources: new Float64Array(
          buffer,
          position + closingValues * 8,
          residentColumns,
        ),
        opening: new Float64Array(
          buffer,
          position + (closingValues + residentColumns) * 8,
          capacity,
        ),
        demandInputs: new Float64Array(
          buffer,
          position + (closingValues + residentColumns + capacity) * 8,
          orderInputs,
        ),
        sections: new Float64Array(
          buffer,
          position + (closingValues + residentColumns + capacity + orderInputs) * 8,
          sectionCount,
        ),
        result: new Float64Array(buffer, position + 7 * 8, closingValues - 7),
      }
    : undefined
  return {
    clearing,
    demand,
    costs,
    prices,
    production,
    params,
    get emergencyMade() {
      return params[parameters.indexOf('emergencyMade')]
    },
    get dockStart() {
      return params[parameters.indexOf('dockStart')]
    },
  }
}
export type Region = ReturnType<typeof region>

function monthlyProduction(
  memory: WebAssembly.Memory,
  api: WebAssembly.Exports,
  world: ReturnType<typeof liveWorld> | undefined,
  clearMarkets: boolean,
  resident?: ResidentLedger,
) {
  const { productionBuffer } = api
  const regionSize = clearMarkets ? api.marketSize : api.regionSize
  const closeMarkets = api.closeMarkets
  if (
    typeof productionBuffer !== 'function' ||
    typeof regionSize !== 'function' ||
    typeof closeMarkets !== 'function'
  )
    throw new Error('月次生産のWasmが必要です')
  let start = productionBuffer()
  const stride = regionSize()
  if (
    stride !==
    8 *
      ((demandFields.length +
        costFields.length +
        priceFields.length +
        productionFields.length) *
        capacity +
        parameters.length +
        (clearMarkets
          ? closingFields.length * capacity +
            closingValues +
            residentColumns +
            capacity + orderInputs + sectionCount
          : 0))
  )
    throw new Error('月次生産の列定義が一致しません')
  const blocks: Region[] = []
  let buffer = memory.buffer
  let tail = new Float64Array(buffer, start)
  let extension = start
  let reserved = 0
  let used = 0
  const combined = clearMarkets && !world
  let count = 0,
    cursor = 0,
    runs = 0,
    processed = 0
  return {
    clearMarkets,
    combined,
    get runs() {
      return runs
    },
    get processed() {
      return processed
    },
    begin(areas: number, sites: number, scratchWords = 0) {
      if (
        !Number.isSafeInteger(areas) ||
        areas < 0 ||
        !Number.isSafeInteger(sites) ||
        sites < areas ||
        !Number.isSafeInteger(scratchWords) ||
        scratchWords < 0
      )
        throw new RangeError('生産地域数が不正です')
      // Reserve space for up to one input per commodity per line, a separate
      // emergency recipe and the four component stores of every dock.
      // Only the live route places a resizable ledger before production.
      // The monthly route keeps its original byte offset even after grow().
      const position = world ? (productionBuffer as () => number)() : start
      if (position !== start) {
        blocks.length = 0
        start = position
      }
      // [markets][world][per-region sections][recipes, then dock stocks per region].
      // The experimental live engine uses a separate scratch ledger instead.
      reserved = combined ? scratchWords : 0
      used = 0
      extension = start + areas * stride
      const end = extension + reserved * 8
      const productionEnd =
        end + 16 * (areas * capacity * (capacity + 1) + sites * 4)
      const needed =
        world?.reserveProduction(productionEnd, scratchWords) ?? productionEnd
      if (needed >= 2 ** 32)
        throw new RangeError('月次生産の作業領域がwasm32の上限を超えました')
      if (needed > memory.buffer.byteLength) {
        resident?.clear()
        memory.grow(Math.ceil((needed - memory.buffer.byteLength) / 65536))
      }
      if (buffer !== memory.buffer) {
        blocks.length = 0
        buffer = memory.buffer
      }
      if (tail.buffer !== buffer || tail.byteOffset !== end)
        tail = new Float64Array(buffer, end)
      count = areas
      cursor = 0
    },
    area(i: number) {
      if (!Number.isInteger(i) || i < 0 || i >= count)
        throw new RangeError('生産地域の添字が不正です')
      return (blocks[i] ??= region(buffer, start + i * stride, clearMarkets))
    },
    // Variable-sized books write directly into this unused tail. Commit
    // their exact length via allocate before starting the next section.
    remaining() {
      return new Float64Array(buffer, extension + used * 8, reserved - used)
    },
    allocate(words: number) {
      if (!Number.isSafeInteger(words) || words < 0 || used + words > reserved)
        throw new RangeError('月次処理の作業領域が不足しています')
      const row = new Float64Array(buffer, extension + used * 8, words)
      used += words
      return row
    },
    get cursor() {
      return cursor
    },
    add(key: number, value: number) {
      if (2 * cursor + 1 >= tail.length)
        throw new RangeError('月次生産の作業領域が不足しています')
      tail[2 * cursor] = key
      tail[2 * cursor + 1] = value
      cursor++
    },
    value(i: number) {
      return tail[2 * i + 1]
    },
    run() {
      if (!count) return
      if (buffer !== memory.buffer ||
          !closeMarkets(count, cursor, stride, reserved, used))
        throw new Error('Wasmの月次生産が失敗しました')
      runs++
      processed += count
    },
  }
}

export function createEngine(
  bytes: BufferSource,
  resident?: ResidentLedger,
  mode: 'markets' | 'live' | 'production' = resident ? 'live' : 'markets',
) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const memory = api.memory
  if (!(memory instanceof WebAssembly.Memory))
    throw new Error('Wasmの作業領域がありません')
  const world = mode === 'live' ? liveWorld(memory, api, resident?.clear) : undefined
  return {
    world,
    production: monthlyProduction(
      memory,
      api,
      world,
      mode !== 'production' && !resident,
      resident,
    ),
    memory,
    resident,
  }
}

// Workers and Bench processes select their engine before creating a world.
export let engine: ReturnType<typeof createEngine> | undefined
let selected: typeof engine
export function setEngine(next: typeof engine) {
  if (engine !== next) {
    engine?.resident?.clear()
    engine?.world?.state.clear()
  }
  engine = selected = next
}

// All indirect calls (including voyages, RNG and national planning) see
// the TS implementation for the whole shift. Never use setEngine here:
// switching a phase must not detach accounts or discard resident rows.
export function withDailyTS(w: World, run: (w: World) => void) {
  if (!engine) return run(w)
  const previous = engine
  engine = undefined
  try {
    run(w)
  } finally {
    engine = previous
  }
}

export function withMonthlyEngine(
  w: World,
  cycle: number,
  close: (w: World, cycle: number) => void,
) {
  if (engine === selected) return close(w, cycle)
  const previous = engine
  engine = selected
  try {
    close(w, cycle)
  } finally {
    engine = previous
  }
}
