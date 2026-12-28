import type { Base, Business } from './types'

type Books = NonNullable<Base['businesses']>
type Workplace = { name: string; shop: Business }
let lists: Map<Books, Workplace[]> | undefined

// One closing only. Jobs, pay, defaults and closures are read from the live
// shop. A new, renamed, replaced or removed shop changes the iteration list.
export function withWorkplaces(run: () => void) {
  const previous = lists
  lists = new Map()
  try {
    run()
  } finally {
    lists = previous
  }
}

export function invalidateWorkplaces(books: Books) {
  lists?.delete(books)
}

// Reuse an earlier array only after checking every name and reference in
// enumeration order. Between closings, even a same-size swap is possible.
const previousRows = new WeakMap<Books, Workplace[]>()
function matches(books: Books, rows: Workplace[]) {
  let i = 0
  for (const name in books) {
    const row = rows[i++]
    if (!row || row.name !== name || row.shop !== books[name]) return false
  }
  return i === rows.length
}

const empty: readonly Workplace[] = []
export function workplaces(books: Books | undefined): readonly Workplace[] {
  if (!books) return empty
  const cached = lists?.get(books)
  if (cached) return cached
  let rows = previousRows.get(books)
  if (!rows || !matches(books, rows)) {
    rows = []
    for (const name in books) rows.push({ name, shop: books[name] })
    previousRows.set(books, rows)
  }
  lists?.set(books, rows)
  return rows
}
