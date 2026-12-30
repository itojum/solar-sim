import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { closeAccounts, productionMonth } from './accounts'
import { commerce } from './commerce'
import { consumerIndex } from './cpi'
import { coldWorld } from './index'
import * as monthly from './monthlyPorts'
import { OrderBook } from './orderBook'
import { askPrice, bidPrice, open, shortage, surplus } from './portQuotes'
import { captureInputs } from './quality'

it('開場注文と売買希望価格は各港の実在庫と一致し、出航後は動いた品目だけ再計算する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const plans = productionMonth(w)!.ports
  const ports = Object.values(w.bases).filter(open)
  const book = OrderBook.begin(w)
  book.startOpening(ports, plans)
  let checked = 0
  for (const b of ports) {
    const order = book.at(b)
    for (let i = 0; i < 40; i++) {
      if (!order.fresh(i)) continue
      checked++
      expect(order.wanted(i, 3)).toBe(shortage(b, i, 3))
      expect(order.spare(i)).toBe(surplus(b, i))
      expect(order.bid(i)).toBe(bidPrice(b, i))
      expect(order.ask(i)).toBe(askPrice(b, i))
    }
  }
  expect(checked).toBeGreaterThan(0)
  const b = ports.find(p => book.at(p).fresh(15) && book.at(p).fresh(16))!
  book.finishOpening()
  b.plant.stock[15] += 100
  book.startOpening(ports, plans)
  expect(book.at(b).fresh(15)).toBe(false)
  expect(book.at(b).fresh(16)).toBe(true)
  expect(book.at(b).wanted(15)).toBe(shortage(b, 15))
  book.finishOpening()
  expect(book.openingPlans).toBeUndefined()
  expect(e.production.runs).toBe(1)
  productionMonth(w)
  expect(plans.get(b)).toBeUndefined()
})

it('地域合算・荷役・実質国内生産を照合し、出荷と会計まで同じ決算を得る', ({
  onTestFinished,
}) => {
  const w = coldWorld(0)
  // Establish the opening price chain. A first ever closing has no prior
  // reference prices, so it must use the TS calculation for real accounts.
  productionMonth(w)
  closeAccounts(w)
  expect(w.chain).toBeDefined()
  const e = marketEngine()
  setEngine(e)
  const shared = vi.spyOn(monthly, 'capSharedOrders')
  const domestic = vi.spyOn(monthly, 'postPortGood')
  const handling = vi.spyOn(monthly, 'portHandling')
  onTestFinished(() => {
    shared.mockRestore()
    domestic.mockRestore()
    handling.mockRestore()
    setEngine(undefined)
  })
  const plans = productionMonth(w)!.ports
  let indices = 0
  for (const b of Object.values(w.bases)) {
    if (!b.plant) continue
    captureInputs(b.plant)
    const plan = plans.get(b)
    if (!plan) continue
    const index = monthly.portIndex(b, plan.data)
    if (index === undefined) continue
    expect(index).toBe(consumerIndex(b))
    indices++
  }
  expect(indices).toBeGreaterThan(0)
  const copy = structuredClone(w)
  commerce(w, 1, plans)
  closeAccounts(w, undefined, plans)
  commerce(copy)
  closeAccounts(copy)
  expect(handling.mock.results.some(r => r.value)).toBe(true)
  expect(shared.mock.results.some(r => r.value)).toBe(true)
  expect(domestic.mock.results.some(r => r.value !== undefined)).toBe(true)
  expect(e.production.runs).toBe(1)
  expect(JSON.stringify(w) === JSON.stringify(copy)).toBe(true)
})
