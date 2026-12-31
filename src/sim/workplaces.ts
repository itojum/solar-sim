import { employmentRevision, stateCode, workplaceRow } from './workplaceColumns'
import type { Base, Business } from './types'

type Books = NonNullable<Base['businesses']>
export type Workplace = {
  name: string
  shop: Business
  // Refreshed by workplaces when the skill ledger rebinds a shop.
  employment?: ReturnType<typeof workplaceRow>
  gear: import('./methods').Equipment | undefined
  plot: import('./plots').Workshop | undefined
}
type Range = {
  columns: NonNullable<Workplace['employment']>['columns']
  ids: Uint32Array
}
type Listing = { rows: Workplace[]; revision: number }

// The numeric index preserves enumeration order, even after transfers and
// slot reuse. A mixed listing still needs its individual row references.
const ranges = new WeakMap<readonly Workplace[], Range>()
export function workplaceRange(rows: readonly Workplace[]) {
  return ranges.get(rows)
}

export function workplaceStateAt(
  rows: readonly Workplace[],
  i: number,
  range: Range | undefined,
) {
  if (range) return range.columns.state[range.ids[i]]
  const { employment, shop } = rows[i]
  return employment ? employment.columns.state[employment.id] : stateCode(shop)
}

function refresh(list: Listing) {
  const { rows } = list
  let changed = list.revision < 0
  for (const row of rows) {
    const job = workplaceRow(row.shop)
    if (row.employment !== job) {
      row.employment = job
      changed = true
    }
  }
  if (changed) {
    const columns = rows[0]?.employment?.columns
    if (columns && rows.every(row => row.employment?.columns === columns)) {
      const ids = ranges.get(rows)?.ids ?? new Uint32Array(rows.length)
      for (let i = 0; i < rows.length; i++) ids[i] = rows[i].employment!.id
      ranges.set(rows, { columns, ids })
    } else ranges.delete(rows)
  }
  list.revision = employmentRevision
}

let linked: Set<Books> | undefined
let lists: Map<Books, Listing> | undefined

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
const previousRows = new WeakMap<Books, Listing>()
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
  let list = lists?.get(books)
  if (!list) {
    list = previousRows.get(books)
    if (!list || !matches(books, list.rows)) {
      const rows: Workplace[] = []
      for (const name in books)
        rows.push({ name, shop: books[name], employment: undefined, gear: undefined, plot: undefined })
      list = { rows, revision: -1 }
      previousRows.set(books, list)
    }
    lists?.set(books, list)
  }
  if (list.revision !== employmentRevision) refresh(list)
  return list.rows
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
      row.gear = b.equipment?.[row.name]
      row.plot = b.plots?.[row.name]
    }
    linked?.add(books)
  }
  return rows
}
