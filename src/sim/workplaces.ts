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

const empty: readonly Workplace[] = []
export function workplaces(books: Books | undefined): readonly Workplace[] {
  if (!books) return empty
  const cached = lists?.get(books)
  if (cached) return cached
  const rows: Workplace[] = []
  for (const name in books) rows.push({ name, shop: books[name] })
  lists?.set(books, rows)
  return rows
}
