import { lot } from './groundRows.fixture'
import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import type { Agreement } from './agreements'
import type { Depot, Quote, Request, Supply } from './ground'
import { GroundAuction } from './groundAuction'
import { contractQuotes } from './groundContracts'
import { coldWorld } from './index'
import { localFreight } from './portQuotes'
import { products } from './products'

it('keeps grade rejections in contract order while omitting orders without consumption', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const item = 15
  function depot(id: string, quality: number, demand: number) {
    const b = structuredClone(w.bases.b0)
    b.id = id
    const line = () => Array<number>(products.length).fill(0)
    b.plant = {
      price: line(),
      stock: line(),
      inputs: line(),
      used: line(),
      made: line(),
      target: line(),
      quality: line(),
      welfare: 1,
    }
    b.plant.quality![item] = quality
    b.plant.used[item] = demand
    const d = { b, received: 1, domesticDays: 30 } as Depot
    d.offer = { depot: d, ...lot(10), ask: 5, preference: 1 } as Supply
    d.order = { depot: d, ...lot(10), bid: 20 } as Request
    return d
  }
  const nodes = new Map([
    ['seller', depot('seller', 1, 0)],
    ['b2', depot('b2', 1, 10)],
    ['b10', depot('b10', 5, 10)],
    ['idle', depot('idle', 1, 0)],
  ])
  function contract(to: string, start: number, reprice = false) {
    return {
      from: 'seller',
      to,
      start,
      reprice,
      item,
      unitPrice: 10,
    } as Agreement
  }
  const rows = [
    contract('b2', 30),
    contract('b10', 30),
    contract('b2', 0, true),
    contract('idle', 0),
  ]
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  const quotes: Quote[] = []
  const n = contractQuotes(
    w,
    item,
    rows,
    nodes,
    new GroundAuction(nodes.keys()),
    quotes,
    () => false,
  )
  expect(n).toBe(3)
  expect(quotes.map((q) => q.agreement)).toEqual([rows[2], rows[1], rows[0]])
  const freight = localFreight(
    nodes.get('seller')!.b,
    nodes.get('b2')!.b,
    item,
    5,
  )
  expect(quotes.map((q) => q.columns.price[q.id])).toEqual([(5 + freight + 20) / 2, 0, 10])
  expect(quotes[1].grade).toBe(0.2)
  expect(engine.world!.counts[256]).toBe(1)
})
