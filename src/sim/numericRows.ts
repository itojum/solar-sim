// A full fill(0) can convert a dense array of doubles back to integers in
// V8, copying its storage again on the first fractional sale. Indexed writes
// keep the backing store and preserve normal array / JSON semantics.
export function clearRow(row: number[] | Float64Array) {
  // Regional production views always retain their double representation.
  if (!Array.isArray(row)) {
    row.fill(0)
    return
  }
  for (let i = 0; i < row.length; i++) row[i] = 0
}

function template(size: number) {
  const row = Array<number>(size).fill(NaN)
  clearRow(row)
  return row
}

// Only the two common ledger widths need templates. Each call owns its copy.
const goods = template(40)
const sectors = template(12)
export function numericRow(size: number) {
  if (size === goods.length) return goods.slice()
  if (size === sectors.length) return sectors.slice()
  return template(size)
}
