import { inheritArms } from './armControl'
import type { World } from './types'
import { electorate, validateUnions, type Union } from './unions'

// Preserve departed signatories for historical queries. No surviving party
// can carry a bilateral clause alone. Transfer a joint mandate only once.
export function depart(
  u: Union,
  day: number,
  exiting: Set<string>,
  heir?: string,
): Union {
  const current = electorate(u, day)
  if (!current.some((id) => exiting.has(id))) return u
  const parties = new Set(current.filter((id) => !exiting.has(id)))
  const members = u.members.map((m) =>
    exiting.has(m.country) && m.since <= day && (m.until ?? Infinity) > day
      ? { ...m, until: day }
      : m,
  )
  if (heir && !parties.has(heir)) {
    members.push({ country: heir, since: day })
    parties.add(heir)
  }
  const clauses = u.clauses.map((c) => {
    if ((c.until ?? Infinity) <= day) return c
    const ratified =
      heir &&
      c.ratified.some((id) => exiting.has(id)) &&
      !c.ratified.includes(heir)
        ? [...c.ratified, heir]
        : c.ratified
    const targets =
      heir && c.targets?.some((id) => exiting.has(id))
        ? [...new Set(c.targets.map((id) => (exiting.has(id) ? heir : id)))]
        : c.targets
    const remaining = ratified.filter((id) => parties.has(id)).length
    if (remaining < 2 || (c.required && remaining !== parties.size))
      return { ...c, until: day }
    return { ...c, ratified, ...(targets && { targets }) }
  })
  return { ...u, members, clauses }
}

// Triggered by dissolution and voluntary absorption as well as federation.
// Incompatible mandates need another vote. Never cancel the heir's other
// memberships or unilaterally transfer short-term, war-specific signatures.
export function inheritUnionRights(w: World, from: string, to: string) {
  const ledger = w.unionLedger
  if (!ledger) return
  const leaving = new Set([from])
  let unions = ledger.unions
  for (const u of ledger.unions) {
    if (!electorate(u, w.day).includes(from)) continue
    const renew =
      u.level < 6 &&
      !u.clauses.some((c) => c.name === '停戦') &&
      !u.clauses.some((c) => c.targets?.includes(to))
    const replace = (heir?: string) =>
      unions.map((entry) =>
        entry === u ? depart(u, w.day, leaving, heir) : entry,
      )
    const candidate = replace(renew ? to : undefined)
    try {
      validateUnions(candidate, w.day)
      unions = candidate
    } catch {
      unions = replace()
      validateUnions(unions, w.day)
    }
  }
  ledger.unions = unions
  inheritArms(w, from, to)
  if (w.treaties) {
    for (const key in w.treaties)
      if (key.split('|').includes(from)) delete w.treaties[key]
  }
  // External receivables are issued by or against individual merchants.
  // closeExternal follows mergedInto for payment and needs the original
  // country pair for its settlement history. Move only open appropriations.
  if (w.external) {
    for (const book of [w.external.bills, w.external.committed]) {
      if (book[from] !== undefined) {
        book[to] = (book[to] ?? 0) + book[from]
        delete book[from]
      }
    }
  }
}
