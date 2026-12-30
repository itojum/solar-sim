import type { Business } from './types'

// Each row has a kind, its input snapshot and a result in the same page.
// The write page is never used for lookups during that closing.
const stride = 18
const FIRST = 1,
  NEXT = 2,
  FACTORY = 3
export type RegionPacket = { data: Float64Array; count: number }
function page(rows: number): RegionPacket {
  return {
    data:
      typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated
        ? new Float64Array(new SharedArrayBuffer(rows * stride * 8))
        : new Float64Array(rows * stride),
    count: 0,
  }
}

export function closeRegions({ data: a, count }: RegionPacket) {
  if (!Number.isInteger(count) || count < 0 || count * stride > a.length)
    throw Error('invalid regional row count')
  for (let k = 0; k < count * stride; k += stride) {
    if (a[k] === FACTORY) {
      const scale = a[k + 1],
        normal = a[k + 2],
        price = a[k + 3],
        lines = a[k + 4]
      a[k + 11] = scale * normal * price * 0.012 * lines
      if (Number.isNaN(a[k + 5])) continue
      const inputs = a[k + 5],
        gap = a[k + 6],
        available = a[k + 7],
        made = a[k + 8]
      a[k + 12] = inputs * Math.min(scale * lines * normal, gap)
      a[k + 13] = inputs * Math.min(Math.max(scale * normal, available), gap)
      a[k + 14] = inputs * made
      continue
    }
    // Prefixes preserve the original addition order if a branch changes.
    const first = a[k] === FIRST
    if (!first && (a[k] !== NEXT || !k || a[k - stride] === FACTORY))
      throw Error('invalid regional prefix')
    for (let j = 1; j <= 7; j++) {
      const value = a[k + j],
        prior = first ? 0 : a[k - stride + 8 + j]
      a[k + 8 + j] =
        j === 7 ? (first ? value : Math.min(prior, value)) : prior + value
    }
    a[k + 16] = a[k + 8] || (first ? 0 : a[k - stride + 16])
  }
}

class Entries {
  packet = page(256)
  heads = new WeakMap<Business, number>()
  items = new WeakMap<Business, number[]>()
  next(kind: number) {
    const p = this.packet,
      k = p.count * stride
    if (k === p.data.length) {
      const larger = page(p.count * 2)
      larger.data.set(p.data)
      p.data = larger.data
    }
    p.data[k] = kind
    p.count++
    return k
  }
  reset() {
    this.packet.count = 0
    this.heads = new WeakMap()
    this.items = new WeakMap()
  }
}
export class RegionalBooks {
  current = new Entries()
  prior = new Entries()
  busy = false
  reused = 0
  begin() {
    if (this.busy) throw Error('regional books in flight')
    this.busy = true
    this.reused = 0
    const old = this.prior
    this.prior = this.current
    this.current = old
    old.reset()
    return this.prior.packet
  }
  complete() {
    if (!this.busy) throw Error('no outstanding regional request')
    this.busy = false
  }
  post(x: Business, first: boolean) {
    if (this.busy) throw Error('regional books in flight')
    const k = this.current.next(first ? FIRST : NEXT),
      a = this.current.packet.data
    if (first) this.current.heads.set(x, k)
    a[k + 1] = x.profit
    a[k + 2] = x.cost ?? 0
    a[k + 3] = x.capacity ?? 0
    a[k + 4] = x.earningsTrend ?? x.profit
    a[k + 5] = x.turnoverTrend ?? x.revenue ?? 0
    a[k + 6] = x.revenue ?? 0
    a[k + 7] = x.losses
    a[k + 8] = Number(x.revenue !== undefined)
  }
  start(x: Business) {
    if (this.busy) throw Error('regional books in flight')
    return this.prior.heads.get(x) ?? -1
  }
  // Once a row differs the rest of this firm stays on the live path.
  valid(k: number, x: Business, first: boolean) {
    if (k < 0) return false
    const { data: a, count } = this.prior.packet
    if (
      k >= count * stride ||
      a[k] !== (first ? FIRST : NEXT) ||
      a[k + 1] !== x.profit ||
      a[k + 2] !== (x.cost ?? 0) ||
      a[k + 3] !== (x.capacity ?? 0) ||
      a[k + 4] !== (x.earningsTrend ?? x.profit) ||
      a[k + 5] !== (x.turnoverTrend ?? x.revenue ?? 0) ||
      a[k + 6] !== (x.revenue ?? 0) ||
      a[k + 7] !== x.losses ||
      a[k + 8] !== Number(x.revenue !== undefined)
    )
      return false
    this.reused++
    return true
  }
  factory(
    head: Business,
    item: number,
    scale: number,
    normal: number,
    price: number,
    lines: number,
  ) {
    if (this.busy) throw Error('regional books in flight')
    const k = this.current.next(FACTORY),
      a = this.current.packet.data
    let items = this.current.items.get(head)
    if (!items) this.current.items.set(head, (items = []))
    items[item] = k
    a[k + 1] = scale
    a[k + 2] = normal
    a[k + 3] = price
    a[k + 4] = lines
    a[k + 5] = NaN // production prohibited at the previous close
    const j = this.prior.items.get(head)?.[item] ?? -1,
      r = this.prior.packet.data
    const hit =
      j >= 0 &&
      r[j + 1] === scale &&
      r[j + 2] === normal &&
      r[j + 3] === price &&
      r[j + 4] === lines
    if (hit) this.reused++
    return { k, j: hit ? j : -1, fixed: hit ? r[j + 11] : undefined }
  }
  materials(
    row: { k: number; j: number },
    inputs: number,
    gap: number,
    available: number,
    made: number,
  ) {
    const { k, j } = row,
      a = this.current.packet.data,
      r = this.prior.packet.data
    a[k + 5] = inputs
    a[k + 6] = gap
    a[k + 7] = available
    a[k + 8] = made
    if (j < 0 || r[j + 5] !== inputs) return
    const same = r[j + 6] === gap && r[j + 7] === available
    const actual = r[j + 8] === made
    return {
      materials: same ? r[j + 12] : undefined,
      batch: same ? r[j + 13] : undefined,
      made: actual ? r[j + 14] : undefined,
    }
  }
}
export const regionalStride = stride

// Only the closing step can see a completed page. Neither the world nor
// its saved representation owns worker state.
export let regionalBooks: RegionalBooks | undefined
export function withRegionalBooks(books: RegionalBooks, run: () => void) {
  const previous = regionalBooks
  regionalBooks = books
  try {
    run()
  } finally {
    regionalBooks = previous
  }
}
