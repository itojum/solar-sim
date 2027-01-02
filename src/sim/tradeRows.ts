import { products } from './products'

// National trade books are sparse tables by partner and item. Reading a
// year of them cell by cell visits hundreds of small objects per country.
// A closed period never changes, so copy it once into contiguous columns
// in ledger order: partners as first recorded, then ascending items.
// A reload, a repeated closing or a merger creates new tables.
type Table = Record<string, Record<number, number>>
type Packed = {
  partners: string[]
  // Process-wide row numbers, used only to address scratch columns.
  rows: number[]
  // End of each partner's run in the two columns below.
  ends: number[]
  items: number[]
  values: number[]
}
const packed = new WeakMap<Table, Packed>()
const numbers = new Map<string, number>()
function rowOf(partner: string) {
  let n = numbers.get(partner)
  if (n === undefined) numbers.set(partner, (n = numbers.size))
  return n
}
export const knownRow = (partner: string) => numbers.get(partner)
export const rowCount = () => numbers.size

export function packTrade(table: Table) {
  const known = packed.get(table)
  if (known) return known
  const t: Packed = { partners: [], rows: [], ends: [], items: [], values: [] }
  for (const partner in table) {
    const goods = table[partner]
    for (let i = 0; i < products.length; i++) {
      const value = goods[i]
      if (value === undefined) continue
      t.items.push(i)
      t.values.push(value)
    }
    t.partners.push(partner)
    t.rows.push(rowOf(partner))
    t.ends.push(t.items.length)
  }
  packed.set(table, t)
  return t
}
