import { transferCultures } from './cultureLedger'
import { distributeOrbit, orbitAccess } from './orbitalAccess'
import { residentsChanged } from './economy'
import { newRing, ringSeats, type Ring } from './frontier'
import { localTech } from './localTech'
import { census } from './demography'
import { resources } from './core'
import type { OrbitalDepot } from './orbitalDepot'
import type { Base, World } from './types'

export type OrbitJobs = { jobs: number; wage: number; rent: number }
export type OrbitHabitat = {
  cultures?: import('./cultureLedger').CultureLedger
  ring: Ring
  people: number
  offer: OrbitJobs
  review: number
  arrears: number
  savings: number
  evacuated: number
}

function relocate(w: World, p: Base, h: OrbitHabitat, n: number) {
  if (n > 0) transferCultures(p, h, n)
  else transferCultures(h, p, -n)
  p.population -= n
  h.people += n
  if (n > 0) census(p).outgoing += n
  else census(p).incoming -= n
  residentsChanged(p, w.factions[p.ownerId])
}

// A rotating module is assembled out of delivered metal. Never allocate
// the same shielding twice when a vacated module reopens.
export function staffOrbit(w: World, p: Base, offer: OrbitJobs) {
  const d = w.orbitalDepots?.[p.id],
    f = w.factions[p.ownerId]
  if (
    !d ||
    !orbitAccess(w, d, p.ownerId) ||
    w.bases[p.id] !== p ||
    d.ownerId !== p.ownerId ||
    p.blockade ||
    p.status === 'abandoned' ||
    !d.serviceUntil ||
    d.serviceUntil <= w.day ||
    d.habitat?.arrears ||
    d.retired ||
    !Number.isSafeInteger(offer.jobs) ||
    offer.jobs <= 0 ||
    !Number.isFinite(offer.wage) ||
    !Number.isFinite(offer.rent) ||
    offer.rent < 0
  )
    return false
  const tech = localTech(p, f)
  const net = offer.wage - offer.rent
  const required =
    0.12 *
    (1 +
      p.damage +
      (p.institutions?.safety ? 0 : 0.2) +
      (100 - f.values.autonomy) / 200)
  if (Math.min(f.tech.life, tech.life) < 4 || net < required || p.damage >= 0.5)
    return false
  const old = d.habitat
  const people = old?.people ?? 0
  const target = Math.min(
    offer.jobs,
    Math.floor(p.population * 0.02) + people,
    100,
  )
  if (
    target <= people ||
    d.stock.food < target * 0.03 ||
    d.stock.water < target * 0.06 ||
    !f.budget ||
    (d.project ?? f.budget).reserves < target * offer.wage
  )
    return false
  const seats = Math.max(target, old ? ringSeats(old.ring) : 0)
  const ring = newRing(seats, p.id, tech.life)
  // Round material orders up to the next hundredth of a unit. In
  // particular 30 * 0.36 / 0.36 would otherwise floor to 29 seats.
  ring.structure = Math.ceil(seats * 48) / 100
  ring.shielding = Math.ceil(seats * 36) / 100
  const cost = Math.max(
    0,
    ring.structure +
      ring.shielding -
      (old ? old.ring.structure + old.ring.shielding : 0),
  )
  if (ringSeats(ring) < target || d.stock.metal < cost) return false
  d.stock.metal -= cost
  const h = (d.habitat ??= {
    people: 0,
    ring,
    offer: { ...offer },
    review: w.day + 30,
    arrears: 0,
    savings: 0,
    evacuated: 0,
  })
  h.ring = ring
  h.offer = { ...offer }
  if (!people) h.review = w.day + 30
  relocate(w, p, h, target - people)
  return true
}

export function reviewOrbit(w: World, d: OrbitalDepot, p: Base) {
  const h = d.habitat
  if (!h || !p || p.status === 'abandoned' || h.review > w.day) return
  h.review = w.day + 30
  const budget = d.project ?? w.factions[d.ownerId]?.budget
  const due = h.arrears + h.people * (h.offer.wage - h.offer.rent)
  const paid = Math.min(due, Math.max(0, budget?.reserves ?? 0))
  if (budget) budget.reserves -= paid
  if (d.colony) d.colony.outlay += paid
  h.savings += paid
  h.arrears = due - paid
  const safe =
    !h.arrears &&
    (d.serviceUntil ?? 0) > w.day &&
    !p.blockade &&
    p.ownerId === d.ownerId
  const keep = safe
    ? Math.max(
        0,
        Math.min(
          h.people,
          h.offer.jobs,
          ringSeats(h.ring),
          Math.floor(d.stock.food / 0.03),
          Math.floor(d.stock.water / 0.06),
        ),
      )
    : 0
  d.stock.food -= keep * 0.03
  d.stock.water -= keep * 0.06
  if (keep < h.people) {
    const leaving = h.people - keep
    h.evacuated += leaving
    relocate(w, p, h, -leaving)
  }
}

// Keep the closed ledger so an outstanding wage claim still has a debtor.
export function retireOrbit(w: World, p: Base) {
  const d = w.orbitalDepots?.[p.id]
  if (
    !d ||
    !orbitAccess(w, d, p.ownerId) ||
    w.bases[p.id] !== p ||
    d.retired ||
    d.flight ||
    (!d.project &&
      d.rights &&
      (d.rights.shares['state/' + d.ownerId] < 100 ||
        Object.keys(d.rights.escrow).length > 0)) ||
    d.habitat?.people ||
    p.blockade ||
    p.status === 'abandoned' ||
    p.ownerId !== d.ownerId
  )
    return false
  for (const r of resources) {
    p.stock[r] += d.stock[r]
    d.stock[r] = 0
  }
  d.retired = true
  if (d.project) distributeOrbit(w, d, 0)
  return true
}
