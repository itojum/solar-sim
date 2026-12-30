import { layOutWorld } from './shapes'
import { expect, it } from 'vitest'
import { createWorld } from './index'
import { empty } from './core'
import { shipGroups, shipIds, voyageIds, withShipIds } from './shipIds'
import { advanceTravel, reservedBeds } from './travel'
import { arrivals, launch, transfer } from './logistics'
import { checkVoyages, voyageRisk } from './voyage'

function scenario() {
  const w = createWorld(55)
  const b = w.bases.b0,
    f = w.factions[b.ownerId]
  const r = transfer(w, 'earth', 'moon', f)!
  const s = launch(w, 'cargo', f, b, r, 'b1')
  w.day = r.depart + 1
  return { w, b, f, r, s }
}
it.each([undefined, 0, 1])(
  'counts same-day departures, returns and arrivals in live bed reservations (slot %s)',
  (slot) => {
    const { w, b, f, r, s } = scenario()
    s.travel = 'tour'
    s.passengers = 3
    withShipIds(
      w,
      () => {
        const ids = shipIds(w)
        expect(shipGroups(w)?.travelers).toEqual(slot ? [s.id] : undefined)
        expect(ids).toEqual([s.id])
        const migrant = launch(w, 'cargo', f, b, r, 'b1', empty())
        migrant.travel = 'migration'
        migrant.passengers = 5
        expect(ids).toEqual([s.id, migrant.id])
        const inbound = {}
        expect(reservedBeds(w, inbound)).toEqual({ b0: 3, b1: 8 })
        expect(inbound).toEqual({ b1: 5 })
        if (slot)
          expect(shipGroups(w)?.owner.get(f.id)).toEqual([s.id, migrant.id])
        w.ships[s.id] = { ...s, travel: 'return', targetId: b.id }
        expect(reservedBeds(w)).toEqual({ b0: 3, b1: 5 })
        delete w.ships[s.id]
        expect(reservedBeds(w)).toEqual({ b1: 5 })
      },
      slot,
    )
    expect(shipGroups(w)).toBeUndefined()
    expect(shipIds(w)).toEqual(Object.keys(w.ships))
  },
)

it('uses fuel margin, damage, flight length and technology, and draws once per leg', () => {
  const { w, b, f, r, s } = scenario()
  const initial = voyageRisk(w, s)
  b.damage = 1
  r.arrive += 500
  expect(voyageRisk(w, s)).toBeGreaterThan(initial)
  const stressed = voyageRisk(w, s)
  f.tech.propulsion = 5
  expect(voyageRisk(w, s)).toBe(stressed)
  expect(voyageRisk(w, { ...s, engine: 5 })).toBeLessThan(stressed)
  checkVoyages(w)
  expect(s.checkedLeg).toBeDefined()
  const clone = structuredClone(w)
  const rng = clone.rngState
  checkVoyages(clone)
  expect(clone.rngState).toBe(rng)
})
it('queues port work in fleet order and skips ships in transit', () => {
  const { w, r, s } = scenario()
  r.arrive = w.day + 10
  s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
  const departing = { ...r, depart: w.day }
  const arriving = { ...r, arrive: w.day }
  w.ships = {
    cargo: { ...s, id: 'cargo' },
    tour: { ...s, id: 'tour', travel: 'tour' },
    fuel: { ...s, id: 'fuel', waitingFuel: w.day, route: undefined },
    board: { ...s, id: 'board', travel: 'tour', route: departing },
    load: { ...s, id: 'load', route: departing },
    visit: { ...s, id: 'visit', travel: 'tour', route: undefined },
    unload: { ...s, id: 'unload', route: arriving },
    land: { ...s, id: 'land', travel: 'return', route: arriving },
  }
  expect(checkVoyages(w)).toEqual({
    ports: ['fuel', 'load', 'unload'],
    passengers: ['board', 'visit', 'land'],
  })
})

it.each(['cargo', 'migration', 'tour', 'return', 'warship'] as const)(
  'resolves a %s lost in flight before unloading',
  (kind) => {
    const { w, r, s } = scenario()
    if (kind === 'warship') {
      s.kind = 'warship'
      w.wars.push({
        shipId: s.id,
        attacker: 'f0',
        defender: 'f1',
        targetId: 'b1',
        started: w.day,
        supply: 70,
        siege: 0,
        cause: 'test',
      })
    } else if (kind !== 'cargo') {
      s.travel = kind
      s.passengers = 25
    }
    s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
    s.failureDay = r.arrive = w.day
    const before = w.bases.b1.stock.food
    const { ports, passengers } = checkVoyages(w)
    arrivals(w, ports)
    advanceTravel(w, passengers)
    expect(w.ships[s.id]).toBeUndefined()
    expect(w.wars).toHaveLength(0)
    expect(w.bases.b1.stock.food).toBe(before)
    expect(
      w.chronicle.some((e) => e.kind === 'crisis' && e.actors.includes(s.id)),
    ).toBe(true)
  },
)

import { renewBookings } from './migrate'
import { isRouteSafe, position, lambert } from '../orbit'
it('updates a legacy pending Sun-crossing booking before departure', () => {
  const { w, s, f } = scenario()
  f.tech.propulsion = 5
  delete s.engine // Legacy saves did not track the installed propulsion unit.
  const depart = 9920.5,
    arrive = depart + 6
  const r1 = position('earth', depart),
    r2 = position('mars', arrive)
  s.route = {
    from: 'earth',
    to: 'mars',
    r1,
    v1: lambert(r1, r2, 6)!.v1,
    depart,
    arrive,
    dv: 99,
  }
  expect(isRouteSafe(s.route)).toBe(false)
  renewBookings(w)
  expect(w.ships[s.id]).toBeDefined()
  expect(isRouteSafe(s.route)).toBe(true)
})

it('keeps transit in manifests, wakes for losses and rebuilds at closing', () => {
  const { w, b, f, r, s } = scenario()
  w.day++
  s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
  r.arrive = w.day + 31
  w.ships.risk = { ...s, id: 'risk', failureDay: w.day + 10 }
  w.ships.due = { ...s, id: 'due', route: { ...r, arrive: w.day + 29 } }
  withShipIds(
    w,
    () => {
      expect(voyageIds(w)).toEqual(['risk', 'due'])
      expect(shipIds(w)).toContain(s.id)
      expect(f.lastFreightDay).toBe(w.day)
    },
    1,
  )
  const ferry = launch(w, 'cargo', f, b, r, b.id, empty())
  w.day++
  withShipIds(
    w,
    () => {
      expect(voyageIds(w)).toEqual(['risk', 'due', ferry.id])
      expect(shipIds(w)).toEqual(Object.keys(w.ships))
    },
    2,
  )
  w.day += 28
  withShipIds(
    w,
    () => {
      expect(voyageIds(w)).not.toContain(s.id)
    },
    0,
  )
  w.day++
  withShipIds(
    w,
    () => {
      expect(voyageIds(w)).toContain(s.id)
    },
    1,
  )
})

it('quotes without drawing and consumes the departure draw once in Zig', async () => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { w, s } = scenario()
  const initial = w.rngState
  const risk = voyageRisk(w, s)
  const ref = structuredClone(w)
  checkVoyages(ref)
  const e = testEngine()
  setEngine(e)
  try {
    expect(voyageRisk(w, s)).toBeCloseTo(risk, 12)
    expect(w.rngState).toBe(initial)
    checkVoyages(w)
    expect(w.rngState).toBe(ref.rngState)
    expect(s.failureDay).toBe(ref.ships[s.id]?.failureDay)
    const state = w.rngState
    checkVoyages(w)
    expect(w.rngState).toBe(state)
    expect(e.world!.counts[25]).toBeGreaterThanOrEqual(2)
  } finally {
    setEngine(undefined)
  }
})

it('keeps live colony missions in launch order through additions and deletion', () => {
  const { w, b, f, r } = scenario()
  withShipIds(w, () => {
    expect(shipGroups(w)?.colonies).toEqual([])
    const first = launch(w, 'colony', f, b, r, undefined, empty())
    launch(w, 'cargo', f, b, r, 'b1', empty())
    const second = launch(w, 'colony', f, b, r, undefined, empty())
    expect(shipGroups(w)?.colonies).toEqual([first.id, second.id])
    delete w.ships[first.id]
    const third = launch(w, 'colony', f, b, r, undefined, empty())
    const live = shipGroups(w)?.colonies.filter(id => w.ships[id]?.kind === 'colony')
    expect(live).toEqual([second.id, third.id])
  }, 1)
})

it('matches fresh scans across departure, arrival and sleeping freight', () => {
  const { w, r, s } = scenario()
  w.day++
  r.arrive = w.day + 45
  s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
  const route = { ...r, depart: w.day + 1, arrive: w.day + 3 }
  w.ships.load = { ...s, id: 'load', route, checkedLeg: undefined }
  w.ships.board = { ...s, id: 'board', route, travel: 'tour', checkedLeg: undefined }
  const plain = structuredClone(w)
  for (let slot = 1; slot <= 5; slot++) {
    withShipIds(w, () => {
      expect(checkVoyages(w)).toEqual(checkVoyages(plain))
      expect(JSON.stringify(w)).toBe(JSON.stringify(plain))
    }, slot)
    w.day++
    plain.day++
  }
})

it('wakes a checked leg for loss or arrival and preserves daily freight dates', () => {
  const { w, r, s } = scenario()
  r.arrive = w.day + 6
  s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
  w.ships.risk = { ...s, id: 'risk', failureDay: w.day + 3 }
  const reference = structuredClone(w)
  for (let slot = 1; slot <= 8; slot++) {
    withShipIds(w, () => {
      const today = checkVoyages(w)
      const scanned = checkVoyages(reference)
      expect(today).toEqual(scanned)
      expect(w.factions[s.ownerId].lastFreightDay).toBe(
        reference.factions[s.ownerId].lastFreightDay,
      )
      expect(w.rngState).toBe(reference.rngState)
      expect(Object.keys(w.ships)).toEqual(Object.keys(reference.ships))
      if (slot === 4) expect(w.ships.risk).toBeUndefined()
      if (slot === 7) expect(today.ports).toContain(s.id)
    }, slot)
    w.day++
    reference.day++
  }
})

it('wakes arrivals in launch order across 32-ship boundaries and new launches', () => {
  const { w, s, r, f, b } = scenario()
  w.day++
  const day = w.day
  const due = new Set([0, 31, 32, 63])
  const expected: string[] = []
  for (let i = 0; i < 64; i++) {
    const id = i === 0 ? s.id : 'test' + i
    const route = { ...r, arrive: day + (due.has(i) ? 3 : 12) }
    w.ships[id] = {
      ...s, id, route,
      checkedLeg: r.from + '/' + r.to + '/' + r.depart,
    }
    if (due.has(i)) expected.push(id)
  }
  for (let slot = 1; slot <= 4; slot++, w.day++) {
    withShipIds(w, () => {
      if (slot === 2) {
        const extra = launch(w, 'cargo', f, b, { ...r, arrive: day + 3 }, b.id)
        extra.checkedLeg = s.checkedLeg ?? r.from + '/' + r.to + '/' + r.depart
        expected.push(extra.id)
      }
      const { ports } = checkVoyages(w)
      expect(ports).toEqual(slot === 4 ? expected : [])
      expect(f.lastFreightDay).toBe(w.day)
    }, slot)
  }
})

it('uses the same manifest slots after a risk check, a new launch and a reload', () => {
  const { w, b, f, r, s } = scenario()
  const layout = Object.keys(s)
  checkVoyages(w)
  expect(s.checkedLeg).toBeDefined()
  expect(Object.keys(s)).toEqual(layout)
  const other = launch(w, 'warship', f, b, r, 'b1', empty())
  expect(Object.keys(other)).toEqual(layout)
  const saved = JSON.stringify(w)
  const restored = JSON.parse(saved) as typeof w
  expect(restored.ships[other.id]).not.toHaveProperty('freighter')
  layOutWorld(restored)
  expect(Object.keys(restored.ships[other.id])).toEqual(layout)
  expect(JSON.stringify(restored.ships)).toBe(JSON.stringify(w.ships))
})
