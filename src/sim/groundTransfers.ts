import * as jobFields from './workplaceColumns'
import type { Quote, Supply } from './ground'
import { workshop, type Manifest } from './ownerStock'
import { stock } from './portQuotes'
import { numericRow } from './numericRows'
import { resources } from './core'
import type { Base } from './types'
import type { Port } from './portQuotes'

// Layout of Transfer followed by one Holding per workshop account.
// Offsets are relative to the transfer section of the price ledger.
const header = 30,
  holding = 11
export function appendTransfer(
  data: number[],
  item: number,
  q: Quote,
  supply: Supply,
  previous = -1,
) {
  const from = supply.depot.b,
    firm = from.businesses?.商社,
    enterprise = from.enterpriseStock,
    accounts = enterprise && workshop(from, item)?.accounts,
    p = from.plant
  const start = data.length
  data.push(
    previous,
    p.salePrice?.[item] || p.price[item] || q.columns.price[q.id],
    +(!!firm && jobFields.state(firm) !== '閉鎖'),
    jobFields.payroll(firm) ?? 0,
    firm?.arrears ?? 0,
    stock(from, item),
    from.merchants ?? 0,
    firm?.reserves ?? 0,
    enterprise?.quantity[item] ?? 0,
    enterprise?.shipped[item] ?? 0,
    enterprise?.direct?.[item] ?? 0,
    enterprise?.loaded?.[item] ?? 0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  )
  for (const owner in accounts) {
    const a = accounts[owner]
    data[start + 12]++
    data.push(
      a.stock,
      a.value,
      a.afloat,
      a.transit,
      a.arrived,
      a.accepted,
      a.cost,
      a.delivered ?? 0,
      a.refused ?? 0,
      0,
      0,
    )
  }
  return start
}

export function currentTransfer(
  post: Float64Array,
  at: number,
  from: Port,
  to: Port,
  item: number,
  version: number,
  start: number,
) {
  if (
    post[at + 13] !== stock(to, item) ||
    post[at + 14] !== stock(from, item) ||
    post[at + 15] !== (from.merchants ?? 0) ||
    post[at + 16] !== (from.businesses?.商社?.reserves ?? 0)
  )
    return false
  // A changed loan or quote can still leave exactly the planned physical
  // balance. Rejoin the existing chain once owner positions match again.
  const enterprise = from.enterpriseStock
  if (!enterprise || post[at + 17] === version) return true
  if (post[at] < 0) return false
  const prior = start + post[at]
  if (
    post[prior + 9] !== enterprise.shipped[item] ||
    post[prior + 10] !== (enterprise.direct?.[item] ?? 0) ||
    post[prior + 11] !== (enterprise.loaded?.[item] ?? 0)
  )
    return false
  if (!post[prior + 12]) return true
  const accounts = workshop(from, item)!.accounts!
  let k = prior + header
  for (const id in accounts) {
    const a = accounts[id]
    if (
      post[k] !== a.stock ||
      post[k + 1] !== a.value ||
      post[k + 2] !== a.afloat ||
      post[k + 3] !== a.transit ||
      post[k + 4] !== a.arrived ||
      post[k + 5] !== a.accepted ||
      post[k + 6] !== a.cost ||
      post[k + 7] !== (a.delivered ?? 0) ||
      post[k + 8] !== (a.refused ?? 0)
    )
      return false
    k += holding
  }
  return true
}

export class GroundTransfer {
  private current: Float64Array
  private offset: number
  private length: number
  private memory?: WebAssembly.Memory
  constructor(row: Float64Array, memory?: WebAssembly.Memory) {
    this.current = row
    this.memory = memory
    this.offset = row.byteOffset
    this.length = row.length
  }
  get row() {
    if (this.memory && !this.current.byteLength)
      this.current = new Float64Array(this.memory.buffer, this.offset, this.length)
    return this.current
  }
  get debit() {
    return this.row[21]
  }
  get value() {
    return this.row[22]
  }
  get duty() {
    return this.row[23]
  }
  get margin() {
    return this.row[24]
  }
  get profit() {
    return this.row[25]
  }
  get landed() {
    return this.row[26]
  }
  get freight() {
    return this.row[28]
  }
  get balance() {
    return this.row[20]
  }
  settle(from: Base, to: Base) {
    to.merchants = this.balance
    from.merchants = this.row[6]
    if (this.row[29] > 0) from.businesses!.商社.reserves = this.row[7]
  }
  ship(from: Port, item: number, immediate: boolean) {
    const row = this.row
    from.plant.stock[item] = row[5]
    if (item < 5) from.stock[resources[item]] = row[5]
    const enterprise = from.enterpriseStock
    if (!enterprise) return
    if (immediate) {
      enterprise.shipped[item] = row[9]
      if (row[27] > 0) (enterprise.direct ??= {})[item] = row[10]
    } else (enterprise.loaded ??= numericRow(40))[item] = row[11]
    if (!row[12]) return
    let k = header,
      manifest: Manifest | undefined
    const accounts = workshop(from, item)!.accounts!
    for (const owner in accounts) {
      const a = accounts[owner],
        units = row[k + 9]
      if (units > 0) {
        a.stock = row[k]
        a.value = row[k + 1]
        a.afloat = row[k + 2]
        a.transit = row[k + 3]
        if (immediate) {
          a.arrived = row[k + 4]
          a.accepted = row[k + 5]
          a.cost = row[k + 6]
          a.delivered = row[k + 7]
          a.refused = row[k + 8]
        }
        ;(manifest ??= []).push({ owner, units, cost: row[k + 10] })
      }
      k += holding
    }
    return manifest
  }
  receive(to: Port, item: number) {
    to.plant.stock[item] = this.row[19]
    if (item < 5) to.stock[resources[item]] = this.row[19]
  }
}
