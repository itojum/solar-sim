import { baseIndex } from './baseIndex'
import type { Claims } from './pension'
import type { Base, Faction, World } from './types'

// The fiscal receipt table sums age bands in residential order and folds
// historic employers into the current payer without merging the claims.
type Origin = { id: string; payer: Faction | undefined; share: number }
type Residence = {
  site: Base
  owner: string
  population: number
  origins: Origin[]
  at: number
}

function payer(w: World, id: string): Faction | undefined {
  let f = w.factions[id]
  while (f?.mergedInto) f = w.factions[f.mergedInto]
  return f
}

function active(b: Base) {
  return b.status !== 'abandoned' && !!b.demography
}

function entitled(b: Base) {
  return !!b.population && !b.unmanned && !!b.demography?.elder
}

export function preparePensions(w: World) {
  const sites = baseIndex(w).all
  const countries = Object.values(w.factions)
  const indices = new Map(countries.map((f, i) => [f.id, i]))
  const rows: Residence[] = []
  let words = 4 + countries.length * 10
  let claims = 0
  for (const b of sites) {
    if (!active(b)) continue
    const d = b.demography!
    const origins: Origin[] = []
    const at = words
    if (entitled(b)) {
      // Do not synthesize a missing employment record before claimBooks.
      if (!d.workYears || !indices.has(b.ownerId)) return
      claims++
      words += 20
      const shares = d.pensionOrigins ?? { [b.ownerId]: 1 }
      for (const id in shares) {
        const f = payer(w, id)
        origins.push({ id, payer: f, share: shares[id] })
        if (f) words += 2
      }
    }
    rows.push({ site: b, owner: b.ownerId, population: b.population, origins, at: words > at ? at : -1 })
  }
  if (!rows.length) return
  let data: Float64Array
  function write(raw: Float64Array) {
    data = raw
    data.fill(0, 0, 4 + countries.length * 10)
    data[0] = countries.length
    data[3] = claims
    for (const { site: b, at, origins } of rows) {
      if (at < 0) continue
      const d = b.demography!
      data[at] = b.population
      data[at + 1] = b.labor?.reference ?? 0.15
      data[at + 2] = indices.get(b.ownerId)!
      data[at + 3] = 0
      for (let i = 13, k = at + 4; i < 21; i++, k += 2) {
        data[k] = d.ages ? d.ages[i] : i === 13 ? d.elder : 0
        data[k + 1] = d.workYears![i]
      }
      let k = at + 20
      for (const origin of origins) {
        if (!origin.payer) continue
        data[at + 3]++
        data[k++] = indices.get(origin.payer.id)!
        data[k++] = origin.share
      }
    }
  }

  function valid() {
    if (baseIndex(w).all !== sites) return false
    let n = 0
    for (const b of sites) {
      if (!active(b)) continue
      const row = rows[n++]
      if (row?.site !== b || row.owner !== b.ownerId || entitled(b) !== (row.at >= 0)) return false
      const { at, origins } = row
      if (at < 0) continue
      const d = b.demography!
      if (!d.workYears || row.population !== b.population ||
          data[at + 1] !== (b.labor?.reference ?? 0.15)) return false
      for (let i = 13, k = at + 4; i < 21; i++, k += 2) {
        const population = d.ages ? d.ages[i] : i === 13 ? d.elder : 0
        if (population !== data[k] || d.workYears[i] !== data[k + 1]) return false
      }
      const shares = d.pensionOrigins ?? { [b.ownerId]: 1 }
      let j = 0
      for (const id in shares) {
        const prior = origins[j++]
        if (prior?.id !== id || prior.share !== shares[id] || prior.payer !== payer(w, id))
          return false
      }
      if (j !== origins.length) return false
    }
    return n === rows.length
  }

  function post() {
    if (!valid()) return
    const result = new Map<Faction, Claims>()
    for (const { site: b, at } of rows) {
      const d = b.demography!
      d.pensionSupport = 0
      d.pensionClaim = at < 0 ? 0 : data[at]
      if (!d.pensionClaim) continue
      d.pensionOrigins ??= { [b.ownerId]: 1 }
      for (let i = 0, k = at + 20; i < data[at + 3]; i++, k += 2) {
        const index = data[k], country = countries[index]
        let book = result.get(country)
        if (!book) {
          const start = 4 + 10 * index
          book = { total: data[start + 6], abroad: data[start + 7], recipients: new Map() }
          result.set(country, book)
        }
        book.recipients.set(b, data[k + 1])
      }
    }
    return result
  }
  return { words, write, post }
}
