import { expect, it, vi } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import {
  agreementRows, auctionAgreements, dueAgreements, fillLocalOrder,
  ordersByPort, placeOrder,
} from './agreements'
import { commerce } from './commerce'
import { coldWorld, relationKey } from './index'
import { agreementWords } from './monthlyAgreements'
import { withTariffBook } from './tariff'

function fixture() {
  const w = coldWorld(2026)
  w.agreements = {}
  w.lines = {}
  const { b0: source, b1: target } = w.bases
  const pair = relationKey(source.ownerId, target.ownerId)
  w.relations[pair] = 95
  function sign(item: number) {
    target.plant!.used[item] = 300
    const a = placeOrder(w, source, target, item, 20, 10)!
    a.next = w.day
    return a
  }
  const retired = sign(11)
  retired.state = '終了'
  retired.ended = w.day - 90
  const filled = sign(15)
  filled.misses = 2
  const missed = sign(16)
  missed.misses = 5
  const pending = sign(17)
  pending.expires = w.day
  pending.inTransit = 10
  pending.delivered = 0
  const expired = sign(18)
  expired.expires = w.day
  return { w, pair, target, source, filled, missed, pending, sign }
}

it('地上契約を一括審査し、削除・納入・連続見送りを経た注文を台帳順で確定する', ({
  onTestFinished,
}) => {
  const { w, filled, missed, pending, source } = fixture()
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const reports = productionMonth(w)!
  const plan = reports.agreements!
  expect(plan.data.length).toBe(agreementWords(w))
  const copy = structuredClone(w)
  const review = plan.consume(w)!
  const due = vi.spyOn(review, 'review')
  const orders = vi.spyOn(review, 'order')
  const queue = auctionAgreements(w, review)
  const contracts = dueAgreements(copy)
  expect(Array.isArray(queue)).toBe(false)
  if (Array.isArray(queue)) throw new Error('地上の契約キューがない')
  expect(queue.items.flat().filter(call => call.turn === queue.turn).map(call => call.agreement))
    .toEqual(contracts)
  expect(pending.reason).toBe('初回の荷受け待ち')
  expect(due.mock.results.filter(result => result.value).length).toBeGreaterThanOrEqual(3)
  fillLocalOrder(w, filled, 20, 10)
  fillLocalOrder(copy, contracts.find(a => a.item === 15)!, 20, 10)
  ordersByPort(w, undefined, review)
  ordersByPort(copy)
  expect(orders.mock.results.some(result => result.value)).toBe(true)
  expect(missed.state).toBe('終了')
  expect(source.supplyOrders).toEqual(copy.bases.b0.supplyOrders)
  expect(w.agreements).toEqual(copy.agreements)
  expect(plan.consume(w)).toBeUndefined()
  expect(e.production.runs).toBe(1)
})

it('開場前の禁輸・同日再決算の古い予測を破棄し、決済後の消費や新しい契約は実値で発注する', ({
  onTestFinished,
}) => {
  const { w, target, filled, pair, sign } = fixture()
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const first = productionMonth(w)!.agreements!
  const second = productionMonth(w)!.agreements!
  expect(first.consume(w)).toBeUndefined()
  w.relations[pair] = -80
  expect(second.consume(w)).toBeUndefined()
  w.relations[pair] = 95
  const reports = productionMonth(w)!
  target.plant!.used[15] += 500
  const fresh = sign(21)
  const copy = structuredClone(w)
  const review = reports.agreements!.consume(w)!
  const rows = agreementRows(w)!
  for (const a of [filled, fresh]) expect(review.order(rows.find(row => row.agreement === a)!)).toBe(0)
  withTariffBook(w, () => commerce(w, 1, reports.ports, { ...reports.agreements!, consume: () => review }), reports.tariffs)
  withTariffBook(copy, () => commerce(copy))
  expect(JSON.stringify(w) === JSON.stringify(copy)).toBe(true)
  expect(e.production.runs).toBe(3)
})
