// Each instance owns its scratch space. No World or save data lives here.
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

function batch<T extends string>(
  memory: WebAssembly.Memory,
  pointer: number,
  fields: readonly T[],
  compute: (first: number, end: number) => number,
) {
  const stride = capacity * Float64Array.BYTES_PER_ELEMENT
  function views() {
    return Object.fromEntries(
      fields.map((name, i) => [
        name,
        new Float64Array(memory.buffer, pointer + i * stride, capacity),
      ]),
    ) as Record<T, Float64Array>
  }
  let columns = views()
  let runs = 0
  return {
    get columns() {
      if (columns[fields[0]].buffer !== memory.buffer) columns = views()
      return columns
    },
    get runs() {
      return runs
    },
    run(first: number, end: number) {
      if (
        !Number.isInteger(first) ||
        !Number.isInteger(end) ||
        first < 0 ||
        first > end ||
        end > capacity
      )
        throw new RangeError('Wasmの品目範囲が不正です')
      if (!compute(first, end)) throw new Error('Wasmの計算結果が不正です')
      runs++
    },
  }
}

export function createEngine(bytes: BufferSource) {
  const api = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  if (
    !(api.memory instanceof WebAssembly.Memory) ||
    typeof api.priceBuffer !== 'function' ||
    typeof api.priceBatch !== 'function'
  )
    throw new Error('価格計算用のWasmが必要です')
  const prices = batch(
    api.memory,
    api.priceBuffer(),
    priceFields,
    api.priceBatch as (first: number, end: number) => number,
  )
  return { prices, memory: api.memory }
}

// Workers and Bench processes select their engine before creating a world.
export let engine: ReturnType<typeof createEngine> | undefined
export function setEngine(next: typeof engine) {
  engine = next
}
