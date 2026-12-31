import { defineTable } from '../storage/soa'
import type { Agreement } from './agreements'
import type { Bank } from './credit'

// Slots belong to the physical contract. Merger, compaction and later
// re-lending never let an old reference alias a new balance.
const loans = defineTable({
  balance: Float64Array,
  principal: Float64Array,
  rate: Float64Array,
  missed: Float64Array,
  age: Float64Array,
  stake: Float64Array,
})
const orders = defineTable({
  expires: Float64Array,
  next: Float64Array,
  interval: Float64Array,
  quantity: Float64Array,
  unitPrice: Float64Array,
  ordered: Float64Array,
  delivered: Float64Array,
  inTransit: Float64Array,
  renewals: Float64Array,
  misses: Float64Array,
})

type Loan = Bank['book'][number]
type Borrower = { debt: number | undefined }
type LoanColumns = ReturnType<typeof loans.allocate>['columns']
type OrderColumns = ReturnType<typeof orders.allocate>['columns']
type Row<C> = { columns: C; id: number; free: number[] }
const slot = Symbol('loan')
const contract = Symbol('contract')
type LoanRow = Row<LoanColumns> & { borrower?: Borrower }
type Line = Loan & { [slot]?: LoanRow }
type Terms = Agreement & { [contract]?: Row<OrderColumns> }

// Each ledger has a single column directory. Growth replaces the views
// in place so every live handle and index sees the same arrays.
function slots<C extends Record<string, Float64Array>>(allocate: (n: number) => { columns: C }) {
  type Pool = { columns: C; used: number; capacity: number; free: number[] }
  const pools = new WeakMap<object, Pool>()
  function pool(owner: object) {
    let data = pools.get(owner)
    if (!data) {
      data = { columns: allocate(64).columns, used: 0, capacity: 64, free: [] }
      pools.set(owner, data)
    }
    return data
  }
  function claim(data: Pool, item: Record<keyof C, number>): Row<C> {
    const { columns, free } = data
    const id = free.pop() ?? data.used++
    if (id === data.capacity) {
      const next = allocate(2 * data.capacity).columns
      for (const key in columns) next[key].set(columns[key])
      Object.assign(columns, next)
      data.capacity *= 2
    }
    for (const key in columns) {
      columns[key][id] = item[key]
      item[key] = undefined!
    }
    return { columns, id, free }
  }
  // Retired records can still be held by the caller. Materialize their
  // final values and invalidate the old handle before reusing its ID.
  function release(row: Row<C>, item: Record<keyof C, number>) {
    const { columns, id } = row
    for (const key in columns) item[key] = columns[key][id]
    row.id = -1
    row.free.push(id)
  }
  return { pool, claim, release }
}

const loanSlots = slots(loans.allocate)
const orderSlots = slots(orders.allocate)

export function releaseLoan(loan: Line) {
  const row = loan[slot]
  if (!row) return
  if (row.borrower) row.borrower.debt = undefined
  loanSlots.release(row, loan)
  loan[slot] = undefined
}

export function bindLoan(bank: Bank, loan: Line, borrower?: Borrower) {
  const pool = loanSlots.pool(bank)
  let row = loan[slot]
  if (row?.columns !== pool.columns) {
    // A merger appends contracts from another bank's column directory.
    if (row) releaseLoan(loan)
    row = loanSlots.claim(pool, loan)
    Object.defineProperty(loan, slot, { value: row, writable: true })
  }
  if (borrower) row.borrower = borrower
  return row
}

export function newLoan(bank: Bank, loan: Loan): Loan {
  bindLoan(bank, loan)
  return loan
}

export function loanRow(loan: Line) {
  return loan[slot]
}

export function orderRow(a: Terms) {
  return a[contract]
}

export function loanBalance(loan: Line): number
export function loanBalance(loan?: Line): number | undefined
export function loanBalance(loan?: Line) {
  const row = loan?.[slot]
  return row ? row.columns.balance[row.id] : loan?.balance
}

export function setLoanBalance(loan: Line, value: number, row = loan[slot]) {
  if (row) {
    row.columns.balance[row.id] = value
    if (row.borrower) row.borrower.debt = undefined
  } else loan.balance = value
  return value
}

type Field = Exclude<keyof LoanColumns, 'balance'>
export function loanNumber(loan: Line, key: Field): number
export function loanNumber(loan: Line | undefined, key: Field): number | undefined
export function loanNumber(loan: Line | undefined, key: Field) {
  const row = loan?.[slot]
  return row ? row.columns[key][row.id] : loan?.[key]
}

export function setLoanNumber(loan: Line, key: Field, value: number) {
  const row = loan[slot]
  if (row) row.columns[key][row.id] = value
  else loan[key] = value
  return value
}

export function releaseOrder(terms: Terms) {
  const row = terms[contract]
  if (!row) return
  orderSlots.release(row, terms)
  terms[contract] = undefined
}

export function bindOrder(book: object, terms: Terms) {
  const pool = orderSlots.pool(book)
  const existing = terms[contract]
  if (existing?.columns === pool.columns) return existing
  if (existing) releaseOrder(terms)
  const row = orderSlots.claim(pool, terms)
  Object.defineProperty(terms, contract, { value: row, writable: true })
  return row
}

type OrderField = keyof OrderColumns
export function orderNumber(a: Terms, key: OrderField): number
export function orderNumber(a: Terms | undefined, key: OrderField): number | undefined
export function orderNumber(a: Terms | undefined, key: OrderField) {
  const row = a?.[contract]
  return row ? row.columns[key][row.id] : a?.[key]
}

export function setOrderNumber(a: Terms, key: OrderField, value: number) {
  const row = a[contract]
  if (row) row.columns[key][row.id] = value
  else a[key] = value
  return value
}

export function exportLoan(loan: Line): Loan {
  const row = loan[slot]
  if (!row) return loan
  const copy = { ...loan }
  const c = row.columns
  for (const key of loanKeys) copy[key] = c[key][row.id]
  return copy
}

export function exportOrder(a: Terms): Agreement {
  const row = a[contract]
  if (!row) return a
  const copy = { ...a }
  const c = row.columns
  for (const key of orderKeys) copy[key] = c[key][row.id]
  return copy
}
const loanKeys = Object.keys(loans.allocate(0).columns) as (keyof LoanColumns)[]
const orderKeys = Object.keys(orders.allocate(0).columns) as OrderField[]

export function exportBank(bank: Bank): Bank {
  return { ...bank, book: bank.book.map(exportLoan) }
}
