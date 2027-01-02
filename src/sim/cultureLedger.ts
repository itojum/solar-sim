import { initialCultureShares } from '../data/cultures'
import { earthCountries } from '../data/earthCountries'
import { initialCulturePopulations, type CulturePopulation } from './cultures'
import type { Base, World } from './types'

// These are whole residents. Economic population retains its fractional part.
// Signed rounding errors are separate for natural change and outgoing groups.
export type CultureLedger = {
  ties?: Record<string, number>
  local?: number
  total: number
  people: CulturePopulation
  growth: Record<string, number>
  migration: Record<string, number>
}

export function cultureLedger(people: CulturePopulation = {}): CultureLedger {
  return {
    people,
    total: Object.values(people).reduce((a, b) => a + b, 0),
    growth: {},
    migration: {},
  }
}

type Holder = { cultures?: CultureLedger }
type PassengerGroup = {
  passengerTies?: Record<string, number>
  passengers: number
  passengerCultures?: CulturePopulation
}

// Synchronous scratch for one resize. Overwrite every active key before
// reading it. Only the outgoing manifest needs to survive the call.
const ids: string[] = []
const amounts: number[] = []
const remainders: number[] = []
const residents: number[] = []

// Largest remainder, with stable ID ties. Only the net daily change is
// needed because births and deaths both use the current population mix.
// Apply in place so ordinary daily updates allocate no scratch arrays.
function resize(
  c: CultureLedger,
  target: number,
  manifest?: CulturePopulation,
) {
  const delta = target - c.total
  if (!delta) return
  const people = c.people
  let count = 0
  const carry = manifest ? c.migration : c.growth
  let left = delta
  for (const id in people) {
    const n = people[id]
    const exact = (n / c.total) * delta + (carry[id] ?? 0)
    const change =
      delta < 0
        ? Math.max(-n, Math.min(0, Math.ceil(exact)))
        : Math.max(0, Math.floor(exact))
    ids[count] = id
    residents[count] = n + change
    remainders[count] = exact - change
    amounts[count++] = Math.abs(change)
    left -= change
  }
  if (!Number.isSafeInteger(left)) throw new Error('Invalid culture allocation')
  // The tie break still uses the culture ID. Repeated remainder
  // comparisons only read packed numbers until the final write-back.
  const direction = Math.sign(delta)
  while (left !== 0) {
    const sign = Math.sign(left)
    let best = -1
    for (let i = 0; i < count; i++) {
      if (sign < 0 && !residents[i]) continue
      if (sign !== direction && !amounts[i]) continue
      if (
        best < 0 ||
        sign * (remainders[i] - remainders[best]) > 0 ||
        (remainders[i] === remainders[best] && ids[i] < ids[best])
      )
        best = i
    }
    if (best < 0) throw new Error('Invalid culture ledger')
    residents[best] += sign
    remainders[best] -= sign
    amounts[best] += sign * direction
    left -= sign
  }
  c.total = target
  for (let i = 0; i < count; i++) {
    const id = ids[i]
    if (manifest && amounts[i]) manifest[id] = amounts[i]
    if (residents[i]) {
      people[id] = residents[i]
      carry[id] = remainders[i]
    } else {
      delete people[id]
      delete c.growth[id]
      delete c.migration[id]
    }
  }
}

export function syncCultures(w: World, b: Base) {
  const c = b.cultures
  if (!c) return
  const target = Math.floor(b.population)
  if (!c.total && target > 0)
    b.cultures = cultureLedger(estimate(w, b.ownerId, target))
  else resize(c, target)
}

function take(c: CultureLedger, n: number) {
  const manifest: CulturePopulation = {}
  resize(c, Math.max(0, c.total - Math.round(n)), manifest)
  return manifest
}

function add(
  target: Holder,
  people: CulturePopulation,
  ties?: Record<string, number>,
) {
  const c = (target.cultures ??= cultureLedger())
  if (ties) {
    const n = Object.values(people).reduce((a, b) => a + b, 0)
    if (n) {
      const current = (c.ties ??= {})
      for (const k of new Set([...Object.keys(current), ...Object.keys(ties)]))
        current[k] =
          ((current[k] ?? 0) * c.total + (ties[k] ?? 0) * n) / (c.total + n)
    }
  }
  for (const id in people) {
    c.people[id] = (c.people[id] ?? 0) + people[id]
    c.total += people[id]
  }
}

export function transferCultures(from: Holder, to: Holder, n: number) {
  if (from.cultures && n > 0)
    add(to, take(from.cultures, n), from.cultures.ties)
}

export function boardCultures(from: Base, group: PassengerGroup) {
  if (from.cultures && group.passengers) {
    if (from.cultures.ties) group.passengerTies = { ...from.cultures.ties }
    group.passengerCultures = take(from.cultures, group.passengers)
  }
}

export function landCultures(to: Base, group: PassengerGroup) {
  if (group.passengerCultures)
    add(to, group.passengerCultures, group.passengerTies)
}

// Called after economic calibration. Allocate all residents to their cities
// first, then transfer the crew from Washington to the station.
export function openCultures(w: World) {
  const sites = Object.values(w.bases)
  const byCity = new Map(sites.map((b) => [b.cityId, b]))
  for (const country of earthCountries) {
    const counts = initialCulturePopulations(
      country.id as keyof typeof initialCultureShares,
      country.cities.map((c) => c.population),
    )
    country.cities.forEach((city, i) => {
      byCity.get(city.id)!.cultures = cultureLedger(counts[i])
    })
  }
  const station = sites.find((b) => b.kind === 'station')!
  transferCultures(byCity.get('us-washington')!, station, station.population)
}

function estimate(w: World, owner: string, n: number) {
  const id = w.factions[owner]?.countryId
  if (id && Object.hasOwn(initialCultureShares, id)) {
    return initialCulturePopulations(id as keyof typeof initialCultureShares, [
      Math.floor(n),
    ])[0]
  }
  return n >= 1 ? { unrecorded: Math.floor(n) } : {}
}

// Only infer an initial distribution when no record exists. A conquest or
// secession must never replace an existing population with its new owner's.
export function restoreBaseCultures(w: World, b: Base) {
  if (w.scenario === 'countries' && b.population > 0)
    b.cultures ??= cultureLedger(estimate(w, b.ownerId, b.population))
}

export function restoreCultures(w: World, legacy = false) {
  if (!legacy && w.scenario !== 'countries') return
  for (const b of Object.values(w.bases)) {
    if (legacy && !w.scenario && b.population > 0)
      b.cultures ??= cultureLedger(estimate(w, b.ownerId, b.population))
    else restoreBaseCultures(w, b)
    const h = w.orbitalDepots?.[b.id]?.habitat
    if (h) h.cultures ??= cultureLedger(estimate(w, b.ownerId, h.people))
  }
  for (const s of Object.values(w.ships)) {
    if (s.passengers) {
      const home = w.bases[s.passengerHomeId ?? s.originId!]
      s.passengerCultures ??= estimate(
        w,
        home?.ownerId ?? s.ownerId,
        s.passengers,
      )
    }
  }
}

export function interventionCultures(w: World, b: Base) {
  if (w.scenario !== 'countries') return
  if (!b.cultures?.total)
    b.cultures = cultureLedger(estimate(w, b.ownerId, b.population))
  else syncCultures(w, b)
}
