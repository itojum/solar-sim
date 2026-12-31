import { expect, it } from 'vitest'
import { pathReceiver, pathSender } from '../worker/flightPaths'
import { exportWorld } from './worldSnapshot'
import { empty } from './core'
import { coldWorld } from './index'
import { RegionalBooks, withRegionalBooks } from './regionalBooks'
import {
  clearShipNumber,
  exportShip,
  openFleet,
  removeShip,
  replaceShip,
  setShipNumber,
  shipNumber,
  shipRow,
} from './shipColumns'
import { addShip, withShipIds } from './shipIds'
import { reservedBeds } from './travel'
import type { Ship } from './types'
import { checkVoyages } from './voyage'

function vessel(id: string): Ship {
  return {
    id,
    name: id,
    ownerId: 'f0',
    kind: 'cargo',
    bodyId: 'earth',
    cargo: empty(),
    passengers: 17,
    dvLeft: 0.75,
    strength: 0,
    waitingFuel: 0,
    risk: 0,
    failureDay: 100,
    travel: 'tour',
    originId: 'b0',
  }
}

it('keeps optional zeroes, deletions and key order across a save and a display frame', () => {
  const w = coldWorld(2026)
  const s = vessel('s0')
  w.ships = { s0: s }
  const plain = structuredClone(s)
  withRegionalBooks(new RegionalBooks(), () => withShipIds(w, () => {}, 0))
  expect(s.passengers).toBeUndefined()
  expect(shipRow(s)!.fleet.data.columns.passengers[shipRow(s)!.id]).toBe(17)
  expect(checkVoyages(w)).toEqual({ ports: ['s0'], passengers: ['s0'] })
  expect(reservedBeds(w)).toEqual({ b0: 17 })
  expect(exportShip(s)).toStrictEqual(plain)
  clearShipNumber(s, 'waitingFuel')
  delete plain.waitingFuel
  setShipNumber(s, 'berths', 28)
  plain.berths = 28
  setShipNumber(s, 'waitingFuel', 2)
  plain.waitingFuel = 2
  const saved = exportWorld(w).ships
  expect(JSON.stringify(saved)).toBe(JSON.stringify({ s0: plain }))
  const { ships, paths } = pathSender()(w.ships, true)
  expect(pathReceiver()(ships, paths, true)).toStrictEqual(saved)
  const loaded = JSON.parse(JSON.stringify(saved))
  openFleet(loaded, Object.keys(loaded))
  expect(exportShip(loaded.s0)).toStrictEqual(plain)
  expect(shipRow(saved.s0)).toBeUndefined()
  expect(s.passengers).toBeUndefined()
})

it('survives fleet growth, ID reuse on return and recycling after losses', () => {
  const w = coldWorld(2026)
  w.ships = {}
  openFleet(w.ships, [])
  const out = addShip(w, vessel('s0'))
  const id = shipRow(out)!.id
  for (let i = 1; i <= 32; i++) addShip(w, vessel('s' + i))
  expect(shipNumber(out, 'dvLeft')).toBe(0.75)
  setShipNumber(out, 'berths', 32)
  const occupied = {}
  reservedBeds(w, undefined, occupied)
  expect(occupied).toEqual({ b0: 32 })
  const back = vessel('s0')
  delete back.failureDay
  replaceShip(w.ships, back)
  const sailing = {}
  reservedBeds(w, undefined, sailing)
  expect(sailing).toEqual({})
  expect(shipRow(out)).toBeUndefined()
  expect(out.failureDay).toBe(100)
  expect(shipRow(back)!.id).toBe(id)
  expect(shipNumber(back, 'failureDay')).toBeUndefined()
  removeShip(w.ships, 's0')
  const next = addShip(w, vessel('s33'))
  expect(shipRow(next)!.id).toBe(id)
  setShipNumber(next, 'passengers', 4)
  expect(back.passengers).toBe(17)
  expect(shipNumber(next, 'passengers')).toBe(4)
})
