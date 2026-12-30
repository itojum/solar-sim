import type { engine } from '../wasm/engine'
import type { Base, Business, FactoryProject, Faction } from './types'
import { factoryItems } from './factories'
import { projectCredit } from './credit'

const header = 6, owner = 6, request = 5
type Monthly = NonNullable<typeof engine>['production']
export type Contribution = (b: Base, project: FactoryProject, bill: number, loan: number) => number | undefined

// One current account per investor, even when several projects compete
// for it. No project can use the same quarter of surplus twice.
export function capitalWords(b: Base) {
  const jobs = b.factoryProjects?.length ?? 0
  if (!jobs) return 0
  return header + (owner + jobs) * Object.keys(b.businesses ?? {}).length + request * jobs
}

export function prepareCapital(
  sites: Base[], f: Faction, monthly: Monthly,
  cash: (shop: Business) => number,
  order: (project: FactoryProject) => number,
) {
  const scopes = new Map<Base, { books: Business[], first: number, next: number }>()
  let words = 0
  for (const b of sites) {
    if (!b.factoryProjects?.length) continue
    const books = Object.values(b.businesses ?? {})
    const first = words + header
    const next = first + owner * books.length
    scopes.set(b, { books, first, next })
    words = next + (request + books.length) * b.factoryProjects.length
  }
  if (!words) return
  const data = monthly.allocate(words)
  const bids = new Map<FactoryProject, number>()
  for (const [b, { books, first, next }] of scopes) {
    const h = first - header
    data[h] = sites.indexOf(b)
    data[h + 1] = books.length
    data[h + 2] = b.factoryProjects!.length
    data[h + 3] = b.kit ?? 0
    let i = first
    for (const name in b.businesses) {
      const x = b.businesses[name]
      data[i] = factoryItems(name)[0] ?? -1
      data[i + 1] = cash(x)
      data[i + 2] = x.reserves
      data[i + 3] = x.capacity ?? 0
      data[i + 4] = +(x.state === '稼働' && !x.arrears)
      i += owner
    }
    i = next
    for (const project of b.factoryProjects!) {
      bids.set(project, i)
      data[i] = order(project)
      data[i + 1] = project.unbanked ? 0 : projectCredit(b, f, project.name, true)
      i += request + books.length
    }
  }

  const contribute: Contribution = (b, project, bill, loan) => {
    const scope = scopes.get(b)
    const k = bids.get(project)
    if (!scope || k === undefined || scope.next !== k || bill !== data[k + 2] || loan !== data[k + 3])
      return
    const own = data[k + 4]
    // Recheck the roster before any withdrawal. A takeover, a different
    // winning bid or a loan correction invalidates subsequent offers.
    let n = 0
    for (const name in b.businesses) {
      const x = b.businesses[name], i = scope.first + n * owner
      if (scope.books[n++] !== x || x.reserves !== data[i + 2] ||
          (x.capacity ?? 0) !== data[i + 3] || +(x.state === '稼働' && !x.arrears) !== data[i + 4]) return
    }
    if (n !== scope.books.length) return
    if (own) {
      for (let j = 0, i = scope.first; j < n; j++, i += owner) {
        const x = scope.books[j]
        const paid = data[k + request + j]
        x.reserves -= paid
        data[i + 2] = x.reserves
        x.reinvested = (x.reinvested ?? 0) + paid
      }
    }
    scope.next = k + request + scope.books.length
    return own
  }
  return { data, contribute }
}
