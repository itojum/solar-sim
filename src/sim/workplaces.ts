import { workplaceRow } from './workplaceColumns'
import type { Base, Business } from './types'

type Books = NonNullable<Base['businesses']>
export type Workplace = {
  name: string
  shop: Business
  // Only valid inside operatingSites, before the closing rebinds slots.
  employment?: ReturnType<typeof workplaceRow>
  gear: import('./methods').Equipment | undefined
  plot: import('./plots').Workshop | undefined
}
let linked: Set<Books> | undefined
let lists: Map<Books, Workplace[]> | undefined

// One closing only. Jobs, pay, defaults and closures are read from the live
// shop. A new, renamed, replaced or removed shop changes the iteration list.
export function withWorkplaces(run: () => void) {
  const previous = lists,
    prior = linked
  linked = new Set()
  lists = new Map()
  try {
    run()
  } finally {
    lists = previous
    linked = prior
  }
}

export function invalidateWorkplaces(books: Books) {
  lists?.delete(books)
  linked?.delete(books)
}

// Array identity is shared by the regional register and the skill index.
// Reuse an earlier array only after checking every name and reference in
// enumeration order. Between closings, even a same-size swap is possible.
const previousRows = new WeakMap<Books, Workplace[]>()
function matches(books: Books, rows: Workplace[]) {
  const names = Object.keys(books)
  if (names.length !== rows.length) return false
  for (let i = 0; i < names.length; i++) {
    const row = rows[i]
    if (row.name !== names[i] || row.shop !== books[row.name]) return false
  }
  return true
}

const empty: readonly Workplace[] = []
export function workplaces(books: Books | undefined): readonly Workplace[] {
  if (!books) return empty
  const cached = lists?.get(books)
  if (cached) return cached
  let rows = previousRows.get(books)
  if (!rows || !matches(books, rows)) {
    rows = []
    for (const name in books)
      rows.push({ name, shop: books[name], employment: undefined, gear: undefined, plot: undefined })
    previousRows.set(books, rows)
  }
  lists?.set(books, rows)
  return rows
}

// Only used from the start of production through tax assessment. Plot
// creation and equipment reviews happen later. Link live records, never
// snapshot their changing balances or skill levels.
export function operatingSites(b: Base) {
  const books = b.businesses
  if (!books) return empty
  const rows = workplaces(books)
  if (!linked?.has(books)) {
    for (const row of rows) {
      row.employment = workplaceRow(row.shop)
      row.gear = b.equipment?.[row.name]
      row.plot = b.plots?.[row.name]
    }
    linked?.add(books)
  }
  return rows
}
