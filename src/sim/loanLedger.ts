// Book positions change at write-off and merger. Allocate stable slots in
// small pages instead. A retired loan never aliases a replacement, even if
// an observer still holds it. Empty pages are collected with their loans.
const slot = Symbol('loan')
type Page = { balances: Float64Array; used: number }
type Borrower = { debt: number | undefined }
type Row = { balances: Float64Array; id: number; borrower?: Borrower }
type Line = { balance: number; [slot]?: Row }
const pages = new WeakMap<object, Page>()

// Shared descriptors are the compatibility boundary for old consumers,
// JSON, structuredClone and single-operation calls outside a closing.
const access = {
  enumerable: true,
  configurable: true,
  get(this: Line) {
    const row = this[slot]!
    return row.balances[row.id]
  },
  set(this: Line, value: number) {
    write(this[slot]!, value)
  },
}

function write(row: Row, value: number) {
  row.balances[row.id] = value
  if (row.borrower) row.borrower.debt = undefined
}

function allocate(bank: object, value: number): Row {
  let page = pages.get(bank)
  if (!page || page.used === page.balances.length) {
    page = { balances: new Float64Array(64), used: 0 }
    pages.set(bank, page)
  }
  const id = page.used++
  const balances = page.balances
  balances[id] = value
  return { balances, id, borrower: undefined }
}

// Install the descriptor at its final position before publishing a fresh
// loan. Replacing an existing data field can put the whole loan in dictionary
// mode. Preserve the precise key order used by plain contracts and saves.
export function newLoan<T extends Line>(bank: object, terms: T): T {
  const loan = {} as T
  for (const key of Object.keys(terms) as (keyof T)[]) {
    if (key === 'balance') Object.defineProperty(loan, key, access)
    else loan[key] = terms[key]
  }
  Object.defineProperty(loan, slot, { value: allocate(bank, terms.balance) })
  return loan
}

// Existing contracts may have external references, so migrate in place.
export function bindLoan(bank: object, loan: Line, borrower?: Borrower) {
  let row = loan[slot]
  if (!row) {
    row = allocate(bank, loan.balance)
    Object.defineProperty(loan, slot, { value: row })
    Object.defineProperty(loan, 'balance', access)
  }
  if (borrower) row.borrower = borrower
}

export function loanBalance(loan: Line) {
  const row = loan[slot]
  return row ? row.balances[row.id] : loan.balance
}

export function setLoanBalance(loan: Line, value: number) {
  const row = loan[slot]
  if (row) write(row, value)
  else loan.balance = value
  return value
}
