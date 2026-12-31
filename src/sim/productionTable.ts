import { defineTable } from '../storage/soa'
import type { Plant } from './accounts'

// Each column is indexed by site * goods + item. The last row is the
// district's working total, never another site in the opening balance.
const goods = 40
const fields = {
  stock: Float64Array,
  price: Float64Array,
  unitCost: Float64Array,
  productionCost: Float64Array,
  embeddedFreight: Float64Array,
  productionFreight: Float64Array,
  stockFreight: Float64Array,
  freight: Float64Array,
  available: Float64Array,
  target: Float64Array,
  made: Float64Array,
  used: Float64Array,
  useTrend: Float64Array,
  forecast: Float64Array,
  plan: Float64Array,
  inputs: Float64Array,
  openingStock: Float64Array,
  quality: Float64Array,
  outputGrade: Float64Array,
  inputGrade: Float64Array,
  salePrice: Float64Array,
  spoiled: Float64Array,
  inquiries: Float64Array,
  netback: Float64Array,
  afloat: Float64Array,
}
const keys = Object.keys(fields) as (keyof typeof fields)[]
const table = defineTable({ ...fields, capacity: Float64Array })

export function productionTable(count: number) {
  const { columns } = table.allocate((count + 1) * goods)
  const rows = Array.from({ length: count + 1 }, (_, j) => {
    const start = j * goods
    const row = {} as Record<keyof typeof fields, Float64Array>
    for (const key of keys)
      row[key] = columns[key].subarray(start, start + goods)
    return row
  })
  // regionalCapacity converts each site's effective capacity to its share
  // in place. Keep the unnormalized total for production and input pricing.
  const output = Array.from({ length: count }, (_, j) =>
    columns.capacity.subarray(j * goods, (j + 1) * goods),
  )
  const capacity = columns.capacity.subarray(count * goods)
  return { rows, output, capacity, columns }
}

// All site views are bound before this pass. Accumulate in site order
// and overwrite each total once, without first clearing the total row.
export function totalProduction(table: ReturnType<typeof productionTable>) {
  const { made, used, inputs, target, useTrend } = table.columns
  const end = used.length - goods
  for (let i = 0; i < goods; i++) {
    let output = 0, use = 0, input = 0, goal = 0, trend = 0
    for (let k = i; k < end; k += goods) {
      output += made[k]
      use += used[k]
      input += inputs[k]
      goal += target[k]
      trend += useTrend[k]
    }
    made[end + i] = output
    used[end + i] = use
    inputs[end + i] = input
    target[end + i] = goal
    useTrend[end + i] = trend
  }
}

// Only copy at first binding or after replacement. Daily meters and the
// next opening then use the same cells. Leave absent optional rows absent
// until distribution would normally create them.
export function bindProduction(
  plant: Plant,
  row: ReturnType<typeof productionTable>['rows'][number],
) {
  // Most openings reuse every view. Check named fields first so V8 can
  // avoid dynamic property loads. A single replaced column still rebinds.
  if (
    plant.stock === row.stock &&
    plant.price === row.price &&
    plant.unitCost === row.unitCost &&
    plant.productionCost === row.productionCost &&
    plant.embeddedFreight === row.embeddedFreight &&
    plant.productionFreight === row.productionFreight &&
    plant.stockFreight === row.stockFreight &&
    plant.freight === row.freight &&
    plant.available === row.available &&
    plant.target === row.target &&
    plant.made === row.made &&
    plant.used === row.used &&
    plant.useTrend === row.useTrend &&
    plant.forecast === row.forecast &&
    plant.plan === row.plan &&
    plant.inputs === row.inputs &&
    (plant.openingStock === undefined || plant.openingStock === row.openingStock) &&
    (plant.quality === undefined || plant.quality === row.quality) &&
    (plant.outputGrade === undefined || plant.outputGrade === row.outputGrade) &&
    (plant.inputGrade === undefined || plant.inputGrade === row.inputGrade) &&
    (plant.salePrice === undefined || plant.salePrice === row.salePrice) &&
    (plant.spoiled === undefined || plant.spoiled === row.spoiled) &&
    (plant.inquiries === undefined || plant.inquiries === row.inquiries) &&
    (plant.netback === undefined || plant.netback === row.netback) &&
    (plant.afloat === undefined || plant.afloat === row.afloat)
  )
    return
  for (const key of keys) {
    const source = plant[key]
    const target = row[key]
    if (source === target) continue
    if (!source) {
      target.fill(0)
      continue
    }
    if (source.length !== goods)
      throw RangeError('invalid regional product count')
    target.set(source)
    plant[key] = target
  }
}

export function exportPlant(plant: Plant) {
  const copy = { ...plant }
  for (const key of keys) {
    const source = plant[key]
    if (source instanceof Float64Array) copy[key] = Array.from(source)
  }
  return copy
}
