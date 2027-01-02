import { sellOutput } from './sales'
import { expect, it, vi } from 'vitest'
import { OrderBook } from './orderBook'
import { advanceCargo, creditMonth, openBank, withLoanIndex } from './credit'
import { START_DAY } from './core'
import { exportStore, surveyExports } from './exports'
import { createWorld, step } from './index'
import { decisionMonths, goodsTurn } from './rotation'
import { surplus, type Port } from './portQuotes'
import { layOutBusiness } from './shapes'
import { canExport } from './stability'
import type { Ship, World } from './types'

const copper = 9

// A town on Mars with a copper deposit and a buyer on Earth that has run out.
function pair() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const [buyer, town] = Object.values(w.bases) as Port[]
  town.bodyId = 'mars'
  town.plant.productionCost![copper] = 1.5
  for (const b of Object.values(w.bases)) {
    if (b === town || !b.plant) continue
    b.plant.stock[copper] = b.plant.target[copper] * 2
  }
  buyer.plant.target[copper] = 100
  buyer.plant.used[copper] = 20
  buyer.plant.made[copper] = 0
  buyer.plant.price[copper] = 40
  buyer.plant.stock[copper] = 0
  return { w, buyer, town }
}

it('asks a distant mine for ore only while the price there pays the way', () => {
  const { w, buyer, town } = pair()
  surveyExports(w)
  const order = town.plant.inquiries![copper]
  expect(order).toBeGreaterThan(0)
  expect(order).toBeLessThanOrEqual(buyer.plant.target[copper])
  // What is left after duty, freight and the merchants' margin.
  expect(town.plant.netback![copper]).toBeGreaterThan(1.5)
  expect(town.plant.netback![copper]).toBeLessThan(40)
  buyer.plant.price[copper] = 1
  surveyExports(w)
  expect(town.plant.inquiries![copper]).toBe(0)
})

it('keeps a profitable remote ore bid when the highest bid is local to the mine', () => {
  const { w, buyer, town } = pair()
  const p = town.plant
  p.target[copper] = 100
  p.used[copper] = 20
  p.stock[copper] = p.made[copper] = 0
  p.price[copper] = 200
  surveyExports(w)
  expect(p.inquiries![copper]).toBeGreaterThan(0)
  expect(p.netback![copper]).toBeLessThan(buyer.plant.price[copper])
  buyer.plant.price[copper] = 1
  surveyExports(w)
  expect(p.inquiries![copper]).toBe(0)
})

it('lets merchants take the cargo but not the stock of the town', () => {
  const { w, town } = pair()
  surveyExports(w)
  const cargo = exportStore(town, copper)
  expect(cargo).toBeGreaterThan(0)
  town.plant.used[copper] = 100
  town.plant.made[copper] = 0
  town.plant.target[copper] = 100 + cargo
  town.plant.stock[copper] = 50
  expect(surplus(town, copper)).toBeLessThanOrEqual(0)
  town.plant.stock[copper] = 100 + 2 * cargo
  expect(surplus(town, copper)).toBeGreaterThanOrEqual(cargo)
})

function shipped(w: World, town: Port, goodsCr: number) {
  w.ships.test = {
    originId: town.id,
    contract: { item: copper, goodsCr: goodsCr * 0.6 },
    parcels: [{ contract: { item: copper, goodsCr: goodsCr * 0.4 } }],
  } as unknown as Ship
  // The mine dug all of it.
  sellOutput(town, '銅鉱山', [copper])
  const books = town.enterpriseStock!
  books.aboard = Array(40).fill(0)
  books.transit = Array(40).fill(0)
  books.aboard[copper] = books.transit[copper] = 100
  surveyExports(w)
}

it('advances wages on cargo at sea and takes them back from the receipts', () => {
  const { w, town } = pair()
  const f = w.factions[town.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 1e6
  const x = layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 0,
    reserves: 0,
    losses: 0,
    reason: '',
    payroll: 100,
  })
  const money = () => bank.cash + x.reserves
  const mine = '銅鉱山'
  advanceCargo(town, f, mine, x, 0)
  expect(x.reserves).toBe(0)
  shipped(w, town, 1000)
  Object.assign(w.ships.test, { route: { arrive: w.day + 30 } })
  withLoanIndex(() => advanceCargo(town, f, mine, x, 50), w)
  expect(x.reserves).toBeCloseTo(150, 8)
  x.reserves = 0
  for (let i = 0; i < 9; i++) {
    advanceCargo(town, f, mine, x, 50)
    x.reserves = 0
  }
  // Never more than 70% of the invoices.
  expect(x.advanced).toBeCloseTo(700, 8)
  expect(bank.loans).toBeCloseTo(700, 8)
  // The ship arrives and the buyer pays.
  delete w.ships.test
  surveyExports(w)
  x.reserves = 1000
  const before = money()
  advanceCargo(town, f, mine, x, 50)
  expect(money()).toBeCloseTo(before, 8)
  expect(x.reserves).toBeCloseTo(300, 8)
  expect(x.advanced).toBeUndefined()
  expect(bank.loans).toBeCloseTo(0, 8)
})

it('writes off an advance whose cargo never arrived', () => {
  const { w, town } = pair()
  const f = w.factions[town.ownerId]
  const bank = (f.bank = openBank())
  bank.cash = bank.equity = 1e6
  const mine = '銅鉱山'
  const x = (town.businesses![mine] = layOutBusiness({
    state: '稼働',
    rate: 1,
    profit: 0,
    reserves: 0,
    losses: 0,
    reason: '',
    payroll: 100,
  }))
  shipped(w, town, 1000)
  advanceCargo(town, f, mine, x, 0)
  expect(x.advanced).toBeCloseTo(100, 8)
  delete w.ships.test
  surveyExports(w)
  x.reserves = 0
  w.day = START_DAY
  for (let i = 0; i < 4; i++) {
    creditMonth(w)
    w.day += 90
  }
  expect(bank.book.some((l) => l.cargo)).toBe(false)
  expect(x.advanced).toBeUndefined()
})

it('clears obsolete cross-body inquiries without quoting local customers', () => {
  const { w, town } = pair()
  for (const b of Object.values(w.bases))
    if (b.bodyId !== 'earth') b.blockade = 'test'
  town.bodyId = 'earth'
  town.blockade = undefined
  const p = town.plant
  p.inquiries = Array.from(p.target, () => 0)
  p.netback = Array.from(p.target, () => 0)
  p.inquiries[17] = p.netback[17] = p.inquiries[copper] = 10
  p.inquiries[27] = 5
  const book = new OrderBook()
  const wanted = vi.spyOn(book.at(town), 'wanted')
  surveyExports(w, book)
  expect(wanted).not.toHaveBeenCalled()
  expect(p.inquiries[17]).toBe(0)
  expect(p.netback[17]).toBe(0)
  expect(p.inquiries[copper]).toBe(0)
  expect(p.inquiries[27]).toBe(5)
  town.bodyId = 'mars'
  surveyExports(w, book)
  expect(wanted).toHaveBeenCalled()
  expect(p.inquiries[copper]).toBeGreaterThan(0)
})

it('keeps an inquiry until the next turn of the good, except at a port that may no longer export', () => {
  const { w, buyer, town } = pair()
  while (!goodsTurn(copper, w.day)) w.day += 30
  const survey = (x = w) => surveyExports(x, undefined, decisionMonths)
  survey()
  const order = town.plant.inquiries![copper]
  const price = town.plant.netback![copper]
  expect(order).toBeGreaterThan(0)
  const closed = structuredClone(w)
  buyer.plant.price[copper] = 1
  for (let m = 1; m < decisionMonths; m++) {
    w.day += 30
    survey()
    expect(town.plant.inquiries![copper]).toBe(order)
    expect(town.plant.netback![copper]).toBe(price)
  }
  w.day += 30
  survey()
  expect(town.plant.inquiries![copper]).toBe(0)
  // 輸出できなくなった港は、担当月を待たずに引き合いを失う。
  const port = closed.bases[town.id]
  port.damage = 1
  expect(canExport(closed, port)).toBe(false)
  closed.day += 30
  survey(closed)
  expect(port.plant!.inquiries![copper]).toBe(0)
})

it('clears an old candidate for a new factory on the next turn of the good', () => {
  const { w, town } = pair()
  const good = 21
  while (!goodsTurn(good, w.day)) w.day += 30
  town.plant.prospects = { [good]: { volume: 1, price: 1e6 }, [good + 1]: { volume: 1, price: 1e6 } }
  for (const b of Object.values(w.bases)) if (b.plant) b.plant.stock.fill(1e12)
  surveyExports(w, undefined, decisionMonths)
  expect(town.plant.prospects).toEqual({ [good + 1]: { volume: 1, price: 1e6 } })
})
