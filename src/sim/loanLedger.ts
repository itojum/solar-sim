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
type Row<C> = { columns: C; id: number }
const slot = Symbol('loan')
const contract = Symbol('contract')
type LoanRow = Row<LoanColumns> & { borrower?: Borrower }
type Line = Loan & { [slot]?: LoanRow }
type Terms = Agreement & { [contract]?: Row<OrderColumns> }

function slots<C extends Record<string, Float64Array>>(allocate: (size: number) => { columns: C }) {
  const pages = new WeakMap<object, { columns: C; used: number }>()
  const size = 64
  return (owner: object, item: Record<keyof C, number>): Row<C> => {
    let page = pages.get(owner)
    if (!page || page.used === size) {
      page = { columns: allocate(size).columns, used: 0 }
      pages.set(owner, page)
    }
    const id = page.used++
    const columns = page.columns
    for (const key in columns) {
      columns[key][id] = item[key]
      // Reserve the existing key order without a second copy or a getter.
      item[key] = undefined!
    }
    return { columns, id }
  }
}
const allocateLoan = slots(loans.allocate)
const allocateOrder = slots(orders.allocate)

export function bindLoan(bank: Bank, loan: Line, borrower?: Borrower) {
  let row = loan[slot]
  if (!row) {
    row = allocateLoan(bank, loan)
    Object.defineProperty(loan, slot, { value: row })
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

export function bindOrder(book: object, terms: Terms) {
  const existing = terms[contract]
  if (existing) return existing
  const row = allocateOrder(book, terms)
  Object.defineProperty(terms, contract, { value: row })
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
