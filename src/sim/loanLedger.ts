// Book positions change at write-off and merger. Allocate stable slots in
// small pages instead. A retired loan never aliases a replacement, even if
// an observer still holds it. Empty pages are collected with their loans.
const slot = Symbol('loan')
type Page = { balances: Float64Array; used: number }
type Line = { balance: number; [slot]?: { balances: Float64Array; id: number } }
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
    const row = this[slot]!
    row.balances[row.id] = value
  },
}

export function bindLoan(bank: object, loan: Line) {
  if (loan[slot]) return
  let page = pages.get(bank)
  if (!page || page.used === page.balances.length) {
    page = { balances: new Float64Array(64), used: 0 }
    pages.set(bank, page)
  }
  const id = page.used++
  const balances = page.balances
  balances[id] = loan.balance
  Object.defineProperty(loan, slot, { value: { balances, id } })
  Object.defineProperty(loan, 'balance', access)
}

export function loanBalance(loan: Line) {
  const row = loan[slot]
  return row ? row.balances[row.id] : loan.balance
}

export function setLoanBalance(loan: Line, value: number) {
  const row = loan[slot]
  if (row) row.balances[row.id] = value
  else loan.balance = value
  return value
}
