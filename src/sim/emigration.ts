import { rankHosts, remoteSettlements, type Host } from './migrationCandidates'
import { askPrice, bidPrice, open, stock, surplus } from './portQuotes'
import { linerHold } from './freighter'
import { products } from './products'
import { tariff } from './tariff'
import { emergencyReasons } from './rotation'
import { boardMigrants } from './movementHistory'
import { clamp, resources, START_DAY } from './core'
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
  // Shared by a country's ports on this body. Only the first eligible
  // sender keeps the list, so loading an older save triggers a survey.
  survey?: { quarter: number; country: string; tech: string; sites: string[] }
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

// Only a timetable signal. The market rechecks actual demand, customs,
// credit, export controls, payload and marginal costs at loading.
const transferEnergy = 0.01
function parcelProspect(w: World, port: Base, host: Base, n: number) {
  if (!open(port) || !open(host)) return 0
  const hold = linerHold(n)
  let best = 0
  for (let i = 5; i < products.length; i++) {
    const gap = host.plant.target[i] - stock(host, i)
    if (!(gap > 0)) continue
    const available = Math.min(gap, surplus(port, i))
    if (!(available > 0)) continue
    const ask = askPrice(port, i)
    const bid = bidPrice(host, i)
    if (!(bid > ask)) continue
    const units = Math.min(available, hold.maxMass / products[i].mass, hold.maxVolume / products[i].volume)
    const net = bid / (1 + tariff(w, port.ownerId, host.ownerId, i)) - ask
    if (units * net > best) best = units * net
  }
  return best
}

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
  connection: boolean,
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
  // Surface transfer and baggage handling, charged with the through fare.
  if (connection) stores.energy += n * transferEnergy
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
  port: Base,
) {
  const operator = port.liners!
  const g = w.factions[host.ownerId]
  const shares = fareShares(f, g)
  let firms: ReturnType<typeof recruiters> | undefined
  let n = planned
  for (let cut = 0; cut < 4; cut++) {
    const v = voyage(w, f, port, operator, host, route, n, port !== b)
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
    const ship = launch(w, 'cargo', f, port, route, host.id, stores)
    if (port !== b) ship.passengerHomeId = b.id
    ship.name = ship.name.replace('輸送船', '移住船')
    ship.purpose = port === b ? '民間の移民航路' : b.name + 'から' + port.name + 'で乗船'
    ship.travel = 'migration'
    ship.passengers = n
    boardMigrants(w, ship)
    ship.berths = n * Math.max(0, 1 - worn)
    ship.fare = fare / n
    ship.fareShares = shares
    boardSavings(b, ship, own, payers.able)
    operator.cash += fare - quote.bill
    quote.take()
    operator.seats -= n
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
function distribute(b: Base, x: Line, sailing: number, months: number) {
  let seats = x.seats + sailing
  for (const a of x.away) seats += a.seats
  const paid = Math.max(0, x.cash - 0.25 * seats * x.berth) * months / 12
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

// Each country freezes admission terms before any of its ports book a voyage.
// With an interval of several months, only ports on a body with an emergency
// book in between. Countries that plan on the same day take different months.
export function emigrate(w: World, f: Faction, homes: Base[], interval = 1) {
  const ports: Base[] = []
  const hubs = new Map<string, Base>()
  const sending = new Map<string, {
    anchor: Base
    urgent: boolean
    recheckRoutes?: boolean
    hosts: Host[]
    pick?: ReturnType<typeof rankHosts>
  }>()
  let pays = false
  for (const b of homes) {
    b.waiting = b.waiting ? b.waiting * 0.9 : undefined
    if (b.ownerId !== f.id || b.unmanned || b.blockade || !b.plant || !b.households ||
        !(b.population >= 20000) || b.status === 'abandoned' ||
        b.status === 'evacuating' || (!b.liners && !b.facilities[5]?.level)) continue
    ports.push(b)
    // Small ports still pay dividends. Only possible senders matter when
    // excluding destinations on the same body.
    if ((b.liners?.cash ?? 0) > 0) pays = true
    if (b.population * maximumWish < smallestParty) continue
    const urgent = emergencyReasons(b, w.day) !== 0
    const group = sending.get(b.bodyId)
    if (group) group.urgent ||= urgent
    else sending.set(b.bodyId, { anchor: b, urgent, hosts: [] })
  }
  if (!ports.length) return
  const serial = Number(f.id.slice(1)) || 0
  const month = Math.floor((w.day - START_DAY) / 30)
  const regular = (month + serial + Math.floor(serial / 30)) % interval === 0
  if (!regular) {
    pays = false
    for (const [body, group] of sending) if (!group.urgent) sending.delete(body)
  }
  const inbound: Record<string, number> = {}
  const sailing: Record<string, number> = {}
  const beds = sending.size || pays ? reservedBeds(w, inbound, sailing) : {}
  function assess(b: Base): Host | undefined {
    // These ports fail admits regardless of the sending country.
    if (b.blockade || b.damage >= 0.3 || b.unrest >= 65 ||
        (b.kind === 'colony' && b.status !== 'stable')) return
    const invitation = recruitment(w, b)
    const intake =
      yearlyIntake(w, b, invitation) -
      (b.demography?.trend[4] ?? 0) -
      (inbound[b.id] ?? 0)
    if (intake < smallestParty || !admits(w, f.id, b, 'migration')) return
    const housing = usableCapacity(b, w.factions[b.ownerId])
    return {
      b,
      // Access depends on the sending country, not its port. Sponsorship
      // changes cash but not diplomatic relations or foreign recruitment.
      access: crossBorder(w, ports[0], b, invitation),
      appeal: attraction(b, housing),
      free: vacancies(w, b, beds, housing),
      intake,
    }
  }
  for (const b of ports) {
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
    if (x.away.length) x.away = x.away.filter((a) => {
      if (a.day > w.day) return true
      x.seats += a.seats
      return false
    })
    if (regular) distribute(b, x, sailing[b.id] ?? 0, interval)
    if (b.kind !== 'station' && x.seats >= smallestParty &&
        x.seats > (hubs.get(b.bodyId)?.liners?.seats ?? 0))
      hubs.set(b.bodyId, b)
  }
  if (!sending.size) return
  // Countries already plan on different days. Shift the quarterly boundary
  // for countries sharing that day as well (f0, f30, f60, ...).
  const quarter = Math.floor((month + (serial + Math.floor(serial / 30)) % 3) / 3)
  const tech = [f.tech.propulsion, f.tech.navigation, f.tech.shipbuilding, f.tech.life].join('/')
  const war = w.wars.some(v => v.attacker === f.id || v.defender === f.id)
  // Overlapping surveys must share the same remaining beds and intake.
  const assessed = new Map<Base, Host | undefined>()
  for (const [body, group] of sending) {
    const line = group.anchor.liners!
    const prior = line.survey
    group.recheckRoutes = !!prior && (prior.country !== f.id || prior.tech !== tech)
    const reuse = !war && !group.urgent &&
      prior?.quarter === quarter && prior.country === f.id && prior.tech === tech &&
      prior.sites.every(id => {
        const b = w.bases[id]
        return b && !b.blockade && b.status !== 'abandoned' && b.status !== 'evacuating'
      })
    const surveyed = reuse
      ? prior.sites.map(id => w.bases[id])
      : remoteSettlements(w, body, f.id)
    for (const b of surveyed) {
      if (!assessed.has(b)) assessed.set(b, assess(b))
      const host = assessed.get(b)
      if (host) group.hosts.push(host)
    }
    if (!reuse) {
      const sites: string[] = []
      group.pick = rankHosts(group.hosts, sites)
      line.survey = { quarter, country: f.id, tech, sites }
    }
  }
  for (const b of ports) {
    const x = b.liners!
    const group = sending.get(b.bodyId)
    if (group?.recheckRoutes) x.closed = {}
    if (!group?.hosts.length || b.population * maximumWish < smallestParty) continue
    // One domestic departure port per body, shared across all local inquiries.
    const hub = hubs.get(b.bodyId)
    const alternative = b.kind !== 'station' && hub && hub !== b &&
      hub.liners!.seats >= smallestParty ? hub : undefined
    const here = attraction(b, usableCapacity(b, w.factions[b.ownerId]))
    let short = 0
    const offers: { h: Host; wishing: number; willing: number }[] = []
    // No bookings change until all offers from this port are ranked.
    let lastBody: string | undefined
    let competing = 0

    const destinationsToCheck = group.pick?.(w.day, b.id) ?? group.hosts
    for (const h of destinationsToCheck) {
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
      if (x.seats >= smallestParty || alternative) offers.push({ h, wishing, willing })
      else {
        // No voyage can leave this port. Record the same maxima without
        // building a list of all destinations and walking it again.
        if (willing > h.free)
          h.b.waiting = Math.max(h.b.waiting ?? 0, willing - h.free)
        const party = Math.floor(Math.min(willing, h.free))
        if (party >= smallestParty) short = Math.max(short, party)
      }
    }
    if (offers.length > 1)
      offers.sort(
        (a, b) =>
          Math.min(b.willing, b.h.free) - Math.min(a.willing, a.h.free) ||
          b.willing - a.willing,
      )
    let sharedSeats = 0
    let tries = 0,
      sailed = false
    for (const { h, wishing, willing } of offers) {
      if (willing > h.free)
        h.b.waiting = Math.max(h.b.waiting ?? 0, willing - h.free)
      const party = Math.floor(Math.min(willing, h.free))
      if (party < smallestParty) continue
      short = Math.max(short, party)
      if (sailed || tries >= 3) continue
      if ((x.closed[h.b.bodyId] ?? 0) > w.day) continue
      tries++
      // Leave at least one day for the feeder and let the next monthly
      // market book parcels before departure. Retain the 60-day outer limit.
      const n = Math.min(party, Math.floor(x.seats))
      const localCargo = n >= smallestParty ? parcelProspect(w, b, h.b, n) : 0
      let port = b
      if (alternative && alternative.liners!.seats >= n) {
        const extra = n * transferEnergy * alternative.plant!.price[resources.indexOf('energy')]
        if (n < smallestParty || parcelProspect(w, alternative, h.b, n) > localCargo + extra)
          port = alternative
      }
      const operator = port.liners!
      const start = port === b && !localCargo ? w :
        { day: w.day + 30 - (w.day - START_DAY) % 30 }
      const route = transfer(start, port.bodyId, h.b.bodyId, f)
      if (!route || route.depart - w.day > bookingDays) {
        x.closed[h.b.bodyId] = route ? route.depart - 45 : w.day + 180
        continue
      }
      const tech = localTech(port, f)
      const largest = Math.floor(
        1800 * (tech.shipbuilding ?? 1) * Math.sqrt(tech.life),
      )
      let left = Math.floor(Math.min(party, operator.seats)),
        pool = wishing
      for (let i = 0; i < 6 && left >= smallestParty; i++) {
        const ship = sail(w, f, b, x, h.b, route, Math.min(left, largest), pool, port)
        if (!ship) break
        const n = ship.passengers
        if (port !== b) sharedSeats += n
        sailed = true
        pool -= n
        left -= n
        h.free -= n
        h.intake -= n
      }
    }
    if (sailed) residentsChanged(b, f)
    let fleet = x.seats + sharedSeats
    for (const a of x.away) fleet += a.seats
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
