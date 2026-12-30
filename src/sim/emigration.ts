import { baseIndex } from './baseIndex'
import { boardMigrants } from './movementHistory'
import { clamp, resources } from './core'
import { usableCapacity } from './habitat'
import { recruitment } from './immigration'
import { boardSkills } from './labs'
import { localTech } from './localTech'
import { launch, transfer } from './logistics'
import { appeal, crossBorder } from './migration'
import { commissionLiner, readyDay } from './missionYard'
import { quoteStores } from './national'
import { boardSavings } from './baggage'
import {
  collectSponsors,
  fareShares,
  payingGroups,
  recruiters,
  sponsorable,
} from './fareShares'
import { combine, costForLeg } from './shipCosts'
import { subscribe, type Holdings } from './equity'
import { missionPrice } from './yardBusiness'
import { admits, reservedBeds, vacancies } from './travel'
import { residentsChanged } from './economy'
import type { Route } from '../orbit'
import type { Base, Faction, World } from './types'

// A passenger line based at one port. Its liners are reused, unlike the
// single-voyage hulls of a state expedition. Investors pay for the hulls,
// passengers for the voyages.
export type Line = {
  seats: number
  cash: number
  // Berths in the yard or on the empty way back, with the day they are free.
  away: { day: number; seats: number }[]
  outside?: Holdings
  // Price of a berth at the last order
  berth: number
  // Emigrants of roughly the last year
  sent: number
  destinations?: Record<string, number>
  // Bodies whose launch window is too far off, with the day to ask again
  closed: Record<string, number>
}

// Everyone weighs the same facts differently. At equal appeal 0.024% of the
// residents would leave for another world in a year. The number falls or
// rises by a factor of e for every 20 points. A game assumption.
const yearlyWish = 0.00024
const wishSpread = 20
// Passengers book at most this long ahead. Earlier quotes would lock up
// both the liners and the people.
const bookingDays = 60
const smallestParty = 100
const maximumWish = yearlyWish * Math.exp(2)
// A liner lasts about 120 voyages or 30 years under way.
const voyages = 120
const service = 10800
const margin = 1.1

// How many newcomers a town can take in within a year. Vacant jobs allow
// more, unemployment fewer. Beds are checked separately.
export function yearlyIntake(
  w: World,
  b: Base,
  invitation = recruitment(w, b),
) {
  const l = b.labor
  return (
    b.population *
    (0.01 + Math.min(0.08, 0.5 * (l?.vacancyRate ?? 0)) + 0.02 * invitation) *
    clamp(1 - 4 * (l?.unemployment ?? 0), 1)
  )
}

const attraction = (b: Base, housing: number) => {
  return appeal(b, clamp((housing - b.population) / Math.max(1, housing), 1))
}

function order(w: World, f: Faction, b: Base, x: Line, wanted: number) {
  const ready = readyDay(w, b, f, 'passenger')
  if (!ready) return
  const tech = localTech(b, f)
  let seats = Math.min(
    wanted,
    Math.floor(1800 * (tech.shipbuilding ?? 1) * Math.sqrt(tech.life)),
  )
  // The hull is the part of a new ship's bill that a reused one is spared.
  const still: Route = {
    from: b.bodyId,
    to: b.bodyId,
    depart: w.day,
    arrive: w.day,
    r1: [0, 0, 0],
    v1: [0, 0, 0],
    dv: 0,
  }
  for (let cut = 0; cut < 4 && seats >= smallestParty; cut++) {
    const make = { passengers: seats, port: b, orbit: true }
    const fresh = costForLeg(f, still, 'cargo', make)
    const refit = costForLeg(f, still, 'cargo', { ...make, reused: true })
    const goods = { ...fresh }
    for (const r of resources) goods[r] = Math.max(0, fresh[r] - refit[r])
    const quote = quoteStores(
      w,
      f.id,
      goods,
      goods.metal,
      missionPrice(b, goods.metal),
      [],
      b,
    )
    if (quote) {
      if (x.cash < quote.bill) {
        const sale = subscribe(w, f, quote.bill - x.cash, x.outside)
        x.cash += sale.paid
        if (sale.held) x.outside = sale.held
      }
      const pay = () => {
        if (x.cash < quote.bill * (1 - 1e-9)) return false
        x.cash = Math.max(0, x.cash - quote.bill)
        quote.take()
        return true
      }
      if (commissionLiner(b, goods.metal, ready, pay)) {
        x.away.push({ day: ready, seats })
        x.berth = quote.bill / seats
        return
      }
    }
    seats = Math.floor(seats / 2)
  }
}

// Quote a voyage for n passengers, there and empty back.
function voyage(
  w: World,
  f: Faction,
  b: Base,
  x: Line,
  host: Base,
  route: Route,
  n: number,
) {
  const out = costForLeg(f, route, 'cargo', {
    reused: true,
    passengers: n,
    port: b,
    orbit: !!b.ring || b.kind === 'station',
  })
  // The empty way home takes as long and as much Δv. Its stores are bought
  // together with those of the outbound leg.
  const back = costForLeg(
    f,
    { ...route, from: route.to, to: route.from },
    'cargo',
    {
      returning: true,
      hullMass:
        (12 + 0.34 * n) * (1 - 0.1 * ((localTech(b, f).shipbuilding ?? 1) - 1)),
      orbit: !!host.ring || host.kind === 'station',
    },
  )
  const stores = combine(out, back)
  const quote = quoteStores(w, f.id, stores, 0, 0, [], b)
  if (!quote) return
  const worn = 1 / voyages + (2 * (route.arrive - route.depart)) / service
  return {
    stores,
    quote,
    worn,
    fare: margin * (quote.bill + worn * n * x.berth),
  }
}

// The states, the firms at the destination and the migrants split the fare.
// Whoever is short of money makes the party smaller, or keeps it in port.
// Residents who want to go come from every income group alike.
function sail(
  w: World,
  f: Faction,
  b: Base,
  x: Line,
  host: Base,
  route: Route,
  planned: number,
  wishing: number,
) {
  const g = w.factions[host.ownerId]
  const shares = fareShares(f, g)
  let firms: ReturnType<typeof recruiters> | undefined
  let n = planned
  for (let cut = 0; cut < 4; cut++) {
    const v = voyage(w, f, b, x, host, route, n)
    if (!v) return
    const { stores, quote, worn, fare } = v
    const own = fare * shares.self
    const payers = payingGroups(b, own / n)
    firms ??= recruiters(host)
    const funded = sponsorable(f, host, g, fare, shares, firms)
    const most = Math.floor(Math.min(n * funded, wishing * payers.share))
    if (most < n) {
      // A smaller party pays a little more per head.
      n = Math.min(most, Math.floor(0.98 * n))
      if (n < smallestParty) return
      continue
    }
    collectSponsors(f, host, g, fare, shares, firms)
    const ship = launch(w, 'cargo', f, b, route, host.id, stores)
    ship.name = ship.name.replace('輸送船', '移住船')
    ship.purpose = '民間の移民航路'
    ship.travel = 'migration'
    ship.passengers = n
    boardMigrants(w, ship)
    ship.berths = n * Math.max(0, 1 - worn)
    ship.fare = fare / n
    ship.fareShares = shares
    boardSavings(b, ship, own, payers.able)
    x.cash += fare - quote.bill
    quote.take()
    x.seats -= n
    x.sent += n
    const destinations = (x.destinations ??= {})
    destinations[host.bodyId] = (destinations[host.bodyId] ?? 0) + n
    boardSkills(b, ship)
    b.population -= n
    if (b.demography) b.demography.outgoing += n
    return ship
  }
}

// Keep working capital of a quarter of the fleet's value and hand on the
// rest over a year, to the funds that bought the hulls.
function distribute(b: Base, x: Line, sailing: number) {
  let seats = x.seats + sailing
  for (let j = 0; j < x.away.length; j++) seats += x.away[j].seats
  const paid = Math.max(0, x.cash - 0.25 * seats * x.berth) / 12
  if (!(paid > 0)) return
  x.cash -= paid
  let held = 0
  for (const id in x.outside) held += x.outside[id]
  if (!(held > 0)) {
    b.dividends = (b.dividends ?? 0) + paid
    return
  }
  const due = (b.fundDividends ??= {})
  for (const id in x.outside)
    due[id] = (due[id] ?? 0) + (paid * x.outside[id]) / held
}

// Runs on the country's own day of the month. A port looks at every open
// town by simple arithmetic and asks for at most three trajectories.
export function emigrate(w: World, f: Faction, homes: Base[]) {
  const ports: Base[] = []
  let sends = false, pays = false, localBody: string | undefined
  let largest = 0, oneOwner = true
  for (let k = 0; k < homes.length; k++) {
    const b = homes[k]
    b.waiting = b.waiting ? b.waiting * 0.9 : undefined
    if (b.unmanned || b.blockade || !b.plant || !b.households ||
        !(b.population >= 20000) || b.status === 'abandoned' ||
        b.status === 'evacuating' || (!b.liners && !b.facilities[5]?.level)) continue
    ports.push(b)
    // Small ports still pay dividends. Only possible senders matter when
    // excluding destinations on the same body.
    if ((b.liners?.cash ?? 0) > 0) pays = true
    if (b.population * maximumWish >= smallestParty) {
      largest = Math.max(largest, b.population)
      if (b.ownerId !== ports[0].ownerId) oneOwner = false
      if (!sends) localBody = b.bodyId
      else if (localBody !== b.bodyId) localBody = undefined
      sends = true
    }
  }
  if (!ports.length) return
  type Host = {
    b: Base
    appeal: number
    free: number
    intake: number
    access: number
    // Scratch for the current port. The ranked candidates are the same
    // towns each time, with different competing bookings and demand.
    willing: number
    wishing: number
    party: number
  }
  const hosts: Host[] = []
  const inbound: Record<string, number> = {}
  const sailing: Record<string, number> = {}
  const beds = sends || pays ? reservedBeds(w, inbound, sailing) : {}
  const sites = sends ? baseIndex(w).all : undefined
  if (sites) for (let k = 0; k < sites.length; k++) {
    const b = sites[k]
    if (b.bodyId === localBody || b.kind === 'station' || b.unmanned) continue
    // These ports fail admits regardless of the sending country.
    if (b.blockade || b.damage >= 0.3 || b.unrest >= 65 ||
        (b.kind === 'colony' && b.status !== 'stable')) continue
    const invitation = recruitment(w, b)
    const intake =
      yearlyIntake(w, b, invitation) -
      (b.demography?.trend[4] ?? 0) -
      (inbound[b.id] ?? 0)
    if (intake < smallestParty || !admits(w, f.id, b, 'migration')) continue
    const access = crossBorder(w, ports[0], b, invitation)
    // No sender can form a party, even before competing bookings and
    // housing limits. With mixed owners, access can differ by sender.
    if (oneOwner && largest * (maximumWish * access) < smallestParty) continue
    const housing = usableCapacity(b, w.factions[b.ownerId])
    hosts.push({
      b,
      // Access depends on the sending country, not its port. Sponsorship
      // changes cash but not diplomatic relations or foreign recruitment.
      access,
      willing: 0,
      wishing: 0,
      party: 0,
      appeal: attraction(b, housing),
      free: vacancies(w, b, beds, housing),
      intake,
    })
  }
  const offers: Host[] = []
  for (let k = 0; k < ports.length; k++) {
    const b = ports[k]
    const x = (b.liners ??= {
      seats: 0,
      cash: 0,
      away: [],
      berth: 0,
      sent: 0,
      closed: {},
    })
    x.sent *= 11 / 12
    const destinations = x.destinations
    if (destinations)
      for (const key of Object.keys(destinations)) destinations[key] *= 11 / 12
    if (x.away.length) {
      let keep = 0
      for (let j = 0; j < x.away.length; j++) {
        const a = x.away[j]
        if (a.day > w.day) x.away[keep++] = a
        else x.seats += a.seats
      }
      x.away.length = keep
    }
    distribute(b, x, sailing[b.id] ?? 0)
    if (!hosts.length || b.population * maximumWish < smallestParty) continue
    const here = attraction(b, usableCapacity(b, w.factions[b.ownerId]))
    let short = 0
    offers.length = 0
    // No bookings change until all offers from this port are ranked.
    let lastBody: string | undefined
    let competing = 0

    for (let j = 0; j < hosts.length; j++) {
      const h = hosts[j]
      if (h.b.bodyId === b.bodyId || h.intake < smallestParty) continue
      const access =
        b.ownerId === ports[0].ownerId
          ? h.access
          : crossBorder(w, b, h.b, recruitment(w, h.b))
      if (b.population * (maximumWish * access) < smallestParty) continue
      const wish =
        yearlyWish *
        Math.exp(clamp((h.appeal - here) / wishSpread, 2, -4)) *
        access
      if (lastBody !== h.b.bodyId) {
        lastBody = h.b.bodyId
        competing = competingBookings(x, lastBody)
      }
      const wishing = b.population * wish - competing
      const willing = Math.min(wishing, h.intake)
      if (!(willing >= smallestParty)) continue
      // Waiting and shipyard demand include every town, even those for
      // which the launch window is closed. Neither depends on rank.
      if (willing > h.free)
        h.b.waiting = Math.max(h.b.waiting ?? 0, willing - h.free)
      const party = Math.min(willing, h.free)
      if (party < smallestParty) continue
      short = Math.max(short, Math.floor(party))
      if (x.seats < smallestParty || (x.closed[h.b.bodyId] ?? 0) > w.day)
        continue
      h.party = party
      h.willing = willing
      h.wishing = wishing
      offers.push(h)
    }
    // At most three routes can be tried. Select the next town in original
    // order, preserving fractional scores until after ranking. A failed
    // window also rules out all other towns on the same world.
    let sailed = false
    for (let tries = 0; tries < 3 && !sailed; tries++) {
      let h: Host | undefined
      for (let j = 0; j < offers.length; j++) {
        const town = offers[j]
        if (town.party === 0 || (tries && (x.closed[town.b.bodyId] ?? 0) > w.day))
          continue
        if (!h || town.party > h.party ||
            (town.party === h.party && town.willing > h.willing)) h = town
      }
      if (!h) break
      const party = Math.floor(h.party)
      h.party = 0
      const route = transfer(w, b.bodyId, h.b.bodyId, f)
      if (!route || route.depart - w.day > bookingDays) {
        x.closed[h.b.bodyId] = route ? route.depart - 45 : w.day + 180
        continue
      }
      const tech = localTech(b, f)
      const largest = Math.floor(
        1800 * (tech.shipbuilding ?? 1) * Math.sqrt(tech.life),
      )
      let left = Math.floor(Math.min(party, x.seats)),
        pool = h.wishing
      for (let i = 0; i < 6 && left >= smallestParty; i++) {
        const ship = sail(w, f, b, x, h.b, route, Math.min(left, largest), pool)
        if (!ship) break
        const n = ship.passengers
        sailed = true
        pool -= n
        left -= n
        h.free -= n
        h.intake -= n
      }
    }
    if (sailed) residentsChanged(b, f)
    let fleet = x.seats
    for (let j = 0; j < x.away.length; j++) fleet += x.away[j].seats
    if (short - fleet >= smallestParty)
      order(w, f, b, x, Math.ceil(short - fleet))
  }
}

// Half of prospective migrants are flexible, half seek one particular
// world. Unattributed departures from older saves remain fully shared.
export function competingBookings(x: Line, body: string) {
  let elsewhere = 0
  for (const key in x.destinations)
    if (key !== body) elsewhere += x.destinations[key]
  return x.sent - 0.5 * Math.min(x.sent, elsewhere)
}
