import { factoryItems, method } from './workplaceCatalog'
import { rolesFor } from './occupationCatalog'
import type { Base, Business } from './types'

type Books = NonNullable<Base['businesses']>
export type Workplace = {
  name: string
  shop: Business
  items: readonly number[]
  roles: ReturnType<typeof rolesFor>
  method: ReturnType<typeof method>
  gear: import('./methods').Equipment | undefined
  plot: import('./plots').Workshop | undefined
}
// Catalogue data is fixed for the lifetime of a workplace name. Store it
// with the roster, separate from equipment and lots which can be replaced.
export function workplaceRow(name: string, shop: Business, b?: Base): Workplace {
  return {
    name,
    shop,
    items: factoryItems(name),
    roles: rolesFor(name),
    method: method(name),
    gear: b?.equipment?.[name],
    plot: b?.plots?.[name],
  }
}

type Index = {
  rows: Workplace[]
  byName?: Map<string, Business>
  checked?: object
  linked?: object
}
const indexes = new WeakMap<Books, Index>()
let closing: object | undefined

// Only a closing needs stable membership. Keep a token on each book rather
// than building a second map and set of every workplace in every month.
export function withWorkplaces(run: () => void) {
  const previous = closing
  closing = {}
  try {
    run()
  } finally {
    closing = previous
  }
}

export function invalidateWorkplaces(books: Books) {
  const index = indexes.get(books)
  if (index) index.checked = index.linked = undefined
}

// The district register has already validated the exact key order and
// replaced every pooled business. Publish its rows without a second scan.
export function indexRegionalWorkplaces(books: Books, rows: Workplace[]) {
  const index = indexes.get(books)
  if (!index) indexes.set(books, { rows, checked: closing })
  else {
    index.rows = rows
    index.byName = undefined
    index.checked = closing
    index.linked = undefined
  }
}

// Never assume equal size means equal membership. If this first pass is
// for production, link the current equipment while checking the names.
function matches(books: Books, rows: Workplace[], b?: Base) {
  let i = 0
  for (const name in books) {
    const row = rows[i++]
    if (!row || row.name !== name || row.shop !== books[name]) return false
    if (b) {
      row.gear = b.equipment?.[name]
      row.plot = b.plots?.[name]
    }
  }
  return i === rows.length
}

const empty: readonly Workplace[] = []
function lookup(books: Books | undefined, b?: Base): readonly Workplace[] {
  if (!books) return empty
  let index = indexes.get(books)
  if (!closing || !index || index.checked !== closing) {
    if (!index || !matches(books, index.rows, b)) {
      const rows: Workplace[] = []
      for (const name in books)
        rows.push(workplaceRow(name, books[name], b))
      index = { rows }
      indexes.set(books, index)
    }
    index.checked = closing
    index.linked = b ? closing : undefined
  } else if (b && index.linked !== closing) {
    for (const row of index.rows) {
      row.gear = b.equipment?.[row.name]
      row.plot = b.plots?.[row.name]
    }
    index.linked = closing
  }
  return index.rows
}

export function workplaces(books: Books | undefined) {
  return lookup(books)
}

// Creditors hold the name of a shop, never a pointer to a past owner.
// Share a directory only after the roster has been checked during this
// closing. Standalone settlements read the supplied books directly.
export function currentShops(books?: Books) {
  if (!closing || !books) return
  const current = indexes.get(books)
  if (!current || current.checked !== closing) return
  if (!current.byName) {
    const directory = new Map<string, Business>()
    for (const row of current.rows) directory.set(row.name, row.shop)
    current.byName = directory
  }
  return current.byName
}

// Plot creation and equipment reviews happen after tax assessment. Keep
// references to the live records through that assessment.
export function operatingSites(b: Base) {
  return lookup(b.businesses, b)
}
