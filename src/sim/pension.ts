import { YEAR } from './core'
import { pensions } from './equity'
import type { Base, Ship, Faction, World } from './types'
import type { Demography } from './demography'

const term = 30 / YEAR
// Mean years of work per resident in each five-year age band, not money.
// Existing residents enter with an estimated record at opening participation.
export function careers(d: Demography) {
  return (d.workYears ??= Array.from({ length: 21 }, (_, i) =>
    Math.min(40, (Math.max(0, Math.min(45, 5 * i + 2.5 - 20)) * 0.48) / 0.57),
  ))
}

// Pool employment-country weights across ages at each residence. Avoid a
// growing country-by-cohort matrix on every ship and in every monthly close.
function origins(b: Base, d: Demography) {
  return (d.pensionOrigins ??= { [b.ownerId]: 1 })
}
function mix(
  current: Record<string, number>,
  share: number,
  incoming: Record<string, number>,
) {
  if (!(share > 0)) return
  for (const country in current) current[country] *= 1 - share
  for (const country in incoming)
    current[country] = (current[country] ?? 0) + incoming[country] * share
  let total = 0
  for (const country in current) {
    if (current[country] < 1e-12) delete current[country]
    else total += current[country]
  }
  if (total !== 1) for (const country in current) current[country] /= total
}

// Spread actual employment over the working cohorts. The extra senior
// participation is a share of all residents, not a share of pensioners.
export function earnYears(b: Base, d: Demography) {
  const years = careers(d)
  if (!b.labor || !b.population) return years
  const employed = b.labor.employed / b.population
  const senior = Math.min(employed, d.seniorParticipation ?? 0)
  const ordinary = (employed - senior) / Math.max(1e-9, d.adult + d.mature)
  let previous = 0,
    earned = 0
  for (let i = 4; i < 21; i++) {
    const rate = i < 13 ? ordinary : senior / Math.max(1e-9, d.elder)
    const before = years[i]
    years[i] = Math.min(40, before + term * Math.min(1, rate))
    const residents =
      d.ages?.[i] ?? (i < 8 ? d.adult / 4 : i < 13 ? d.mature / 5 : d.elder / 8)
    previous += before * residents
    earned += (years[i] - before) * residents
  }
  postCareer(b, d, earned > 0 ? earned / (previous + earned) : 0)
  return years
}

export function postCareer(b: Base, d: Demography, share: number) {
  const weights = origins(b, d)
  const owner = b.ownerId
  if (!(share > 0) || weights[owner] === 1) return
  // This month's work has a single payer. Append a first domestic claim
  // after all existing payers, then scale and total in that exact order.
  weights[owner] ??= 0
  let total = 0
  for (const country in weights) {
    const retained = weights[country] * (1 - share)
    const value = country === owner ? retained + share : retained
    if (value < 1e-12) delete weights[country]
    else {
      weights[country] = value
      total += value
    }
  }
  if (total !== 1) for (const country in weights) weights[country] /= total
}

// The accrued claim belongs to residents. Move cohort means, not the cash
// of their former country. No new rights accrue while in transit.
type Manifest = Pick<Ship, 'pensionYears' | 'passengers'>
export function boardPension(b: Base, s: Manifest) {
  if (s.passengers && b.demography)
    s.pensionYears = {
      years: careers(b.demography).slice(),
      origins: { ...origins(b, b.demography) },
    }
}
export function landPension(b: Base, s: Manifest) {
  const incoming = s.pensionYears
  if (!incoming) return
  s.pensionYears = undefined
  if (!b.demography || !b.population || !s.passengers) return
  const years = careers(b.demography)
  const share = Math.min(1, s.passengers / b.population)
  let old = 0,
    added = 0
  for (let i = 4; i < 21; i++) {
    const residents = b.demography.ages?.[i] ?? 1
    old += residents * years[i] * (1 - share)
    added += residents * incoming.years[i] * share
    years[i] += (incoming.years[i] - years[i]) * share
  }
  if (added > 0)
    mix(origins(b, b.demography), added / (old + added), incoming.origins)
}

// Monthly local reference pay indexed to current living costs. One percent
// per working year up to forty years. The fund and the public programme
// settle this same claim in that order.
export function pensionClaim(b: Base) {
  const d = b.demography
  if (!d || !b.population || b.unmanned || !d.elder) return 0
  const years = careers(d)
  let accrued = 0
  if (d.ages) for (let i = 13; i < 21; i++) accrued += d.ages[i] * years[i]
  else accrued = d.elder * years[13]
  return b.population * accrued * 0.01 * (b.labor?.reference ?? 0.15)
}

export type Claims = {
  total: number
  abroad: number
  recipients: Map<Base, number>
}
export function claimBooks(w: World) {
  const books = new Map<Faction, Claims>()
  for (const id in w.bases) {
    const b = w.bases[id],
      d = b.demography
    if (!d || b.status === 'abandoned') continue
    d.pensionSupport = 0
    d.pensionClaim = pensionClaim(b)
    if (!d.pensionClaim) continue
    const weights = origins(b, d)
    for (const country in weights) {
      let payer = w.factions[country]
      while (payer?.mergedInto) payer = w.factions[payer.mergedInto]
      if (!payer) continue
      let book = books.get(payer)
      if (!book)
        books.set(
          payer,
          (book = { total: 0, abroad: 0, recipients: new Map() }),
        )
      const amount = d.pensionClaim * weights[country]
      book.total += amount
      if (payer.id !== b.ownerId) book.abroad += amount
      book.recipients.set(b, (book.recipients.get(b) ?? 0) + amount)
    }
  }
  return books
}

export function settlePensions(
  f: Faction,
  book: Claims | undefined,
  homes: Base[],
  ordinary: number,
  weight: (b: Base) => number,
) {
  if (!book?.total) return
  const covered = pensions(f, term, book.total) / book.total
  // Protect directed unemployment support. Export only the foreign
  // beneficiaries' share of ordinary social transfers, never another
  // country's awards. The next closing credits each benefit once.
  const abroad = Math.min(ordinary / book.total, 1 - covered)
  const exported = abroad * book.abroad
  const local = ordinary - exported
  for (const b of homes) {
    if (exported > 0)
      b.transfer = Math.max(0, (b.transfer ?? 0) - exported * weight(b))
  }
  for (const [b, claim] of book.recipients) {
    const resident = f.id === b.ownerId
    b.pension = (b.pension ?? 0) + claim * (covered + (resident ? 0 : abroad))
    if (resident)
      b.demography!.pensionSupport = Math.min(
        local * weight(b),
        claim * (1 - covered),
      )
  }
}
