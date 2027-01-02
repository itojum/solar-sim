import { factoryItems, method } from './workplaceCatalog'
import { rolesFor } from './occupationCatalog'
import type { Base, Business } from './types'

type Books = NonNullable<Base['businesses']>
type Workplace = {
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
function workplaceRow(name: string, shop: Business, b?: Base): Workplace {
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
  checked?: object
  linked?: object
}
const indexes = new WeakMap<Books, Index>()
// Membership is trusted only within one closing. Outside it, every call
// checks the names and references again.
let closing: object | undefined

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

// Plot creation and equipment reviews happen after tax assessment. Keep
// references to the live records through that assessment.
export function operatingSites(b: Base) {
  return lookup(b.businesses, b)
}
