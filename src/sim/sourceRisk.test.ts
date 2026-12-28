import { it, expect } from 'vitest'
import { createWorld } from './index'
import { sourceRisk } from './sourceRisk'
import { bookSale, closeAccounts } from './accounts'
import { relationKey } from './core'
import { open } from './portQuotes'

it('measures physical dependence, not invoice value or city count, and waives it for emergencies and friends', () => {
  const w = createWorld(2026),
    b = w.bases.b1,
    a = w.bases.b0
  if (!open(b)) throw Error()
  const f = w.factions[b.ownerId]
  w.day += 30
  bookSale(w, a, b, 15, 90, 1, 0)
  bookSale(w, w.bases.b2, b, 15, 10, 100, 0)
  closeAccounts(w)
  expect(f.tradeWindow!.at(-1)!.volumes![a.ownerId][15]).toBe(90)
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = 0
  b.plant.target[15] = 10
  b.plant.stock[15] = 5
  const risk = sourceRisk(w)
  expect(risk(b, a.ownerId, 15)).toBeGreaterThan(0)
  expect(risk(b, w.bases.b2.ownerId, 15)).toBe(0)
  expect(risk(b, a.ownerId, 16)).toBe(0)
  w.relations[key] = 80
  expect(risk(b, a.ownerId, 15)).toBe(0)
  w.relations[key] = 0
  b.plant.stock[15] = 0
  expect(risk(b, a.ownerId, 15)).toBe(0)
  delete f.tradeWindow!.at(-1)!.volumes
  expect(sourceRisk(w)(b, a.ownerId, 15)).toBe(0)
})
