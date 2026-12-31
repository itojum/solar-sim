import { lot, prices } from './groundRows.fixture'
import { expect, it, vi } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { coldWorld } from './index'
import { openBank } from './credit'
import { GroundSales } from './groundSales'
import type { Depot, Quote } from './ground'
import { products } from './products'
import type { Business } from './types'

it('writes each opening once for interleaved buyers sharing one bank', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026),
    item = 15
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  function depot(id: string) {
    const b = w.bases[id]
    b.merchants = 0
    const row = () => products.map(() => 100)
    b.plant = {
      price: row(),
      made: row(),
      used: row(),
      inputs: row(),
      stock: row(),
      target: row(),
      welfare: 1,
    }
    return {
      b,
      region: { sites: [b], inventory: 100, need: 0 },
      received: 100,
      sent: 100,
      eligible: true,
      closed: false,
    } as unknown as Depot
  }
  const a = depot('b0'),
    b = depot('b19'),
    seller = depot('b1')
  b.b.ownerId = a.b.ownerId
  const bank = (w.factions[a.b.ownerId].bank = openBank())
  bank.cash = bank.equity = 100000
  const draws = [
    { due: w.day + 200, amount: 7 },
    { due: w.day + 300, amount: 4 },
  ]
  bank.book.push({
    base: a.b.id,
    name: '商社',
    balance: 11,
    principal: 11,
    merchant: 0,
    imports: draws,
    missed: 0,
    overdue: 0,
    rate: 0.05,
    stake: 0,
    age: 0,
  })
  a.b.businesses = {
    商社: { state: '稼働', reserves: 90, payroll: 20 } as Business,
  }
  const order = (depot: Depot) => ({
    depot,
    ...lot(10, Infinity),
    bid: 120,
  })
  const first = order(a),
    second = order(b)
  const quotes = [first, second, first].map((order) => ({
    order,
    supply: { depot: seller, ...lot(3), use: 0, keep: 0 },
    agreement: { quantity: 3 },
    ...prices(110),
    freight: 0,
    duty: 0,
    days: 40,
  })) as unknown as Quote[]
  const sales = new GroundSales(w)
  const ledger = e.world!.ledger
  let inspected = 0
  const results: Float64Array[] = []
  const spy = vi
    .spyOn(e.world!, 'ledger')
    .mockImplementation((kind, n, write) => {
      const plan = ledger(kind, n, (d) => {
        if (kind === 158) d.fill(NaN)
        write(d)
        if (kind !== 158) return
        const credit = d.subarray(1, 1 + d[0])
        const next = 6 + credit[5]
        const third = next + 6 + credit[next + 5]
        expect(credit[next + 1]).toBe(0)
        expect(credit[next + 6]).toBeNaN()
        expect(credit[third + 1]).toBe(next)
        expect(credit[third + 4]).toBe(0)
        expect(credit.subarray(third + 6).every(Number.isNaN)).toBe(true)
        if (inspected) {
          for (const address of credit.subarray(6 + 34, 6 + 38))
            expect(address).toBeGreaterThan(0)
          expect(credit[6 + 52]).toBeLessThan(0)
          expect(credit[6 + 53]).toBeNaN()
          expect(credit[6 + 54]).toBe(w.day + 300)
          expect(credit[6 + 55]).toBe(4)
        }
        inspected++
      })
      if (kind === 158) results.push(plan.slice())
      return plan
    })
  onTestFinished(() => spy.mockRestore())
  sales.prepare(item, quotes, quotes.length, () => false, 0)
  sales.release()
  // Register the pre-existing draw and keep the new maturity inline.
  const fresh = draws.pop()!
  e.world!.state.bind(w)
  draws.push(fresh)
  sales.prepare(item, quotes, quotes.length, () => false, 0)
  sales.release()
  expect(inspected).toBe(2)
  expect(results[1]).toEqual(results[0])
  expect(bank.cash).toBe(100000)
})
