// A full fill(0) can convert a dense array of doubles back to integers in
// V8, copying its storage again on the first fractional sale. Indexed writes
// keep the backing store and preserve normal array / JSON semantics.
export function clearRow(row: number[]) {
  for (let i = 0; i < row.length; i++) row[i] = 0
}

function template(size: number) {
  const row = Array<number>(size).fill(NaN)
  clearRow(row)
  return row
}

// Only the common ledger widths need templates. Each call owns its copy.
const goods = template(40)
const sectors = template(12)
const basics = template(5)
const grades = template(40)
for (let i = 0; i < grades.length; i++) grades[i] = 1

// Quality starts at one and changes by fractional weighted averages.
export function gradeRow(size: number) {
  return size === grades.length ? grades.slice() : Array<number>(size).fill(1)
}

export function numericRow(size: number) {
  if (size === goods.length) return goods.slice()
  if (size === sectors.length) return sectors.slice()
  if (size === basics.length) return basics.slice()
  return template(size)
}
