import { expect, it } from 'vitest'
import { excluded, unfunded, type Depot, type Request } from './ground'
import { lot } from './groundRows.fixture'
import { coldWorld } from './index'
import type { Business } from './types'

const item = 21
// 後払いの枠は月間売上100の4分の1、25Cr。
function buyer() {
  const w = coldWorld(23), b = w.bases.b1
  w.external = { debts: {}, pairs: {}, bills: {}, committed: {} }
  b.businesses = { 商社: { state: '稼働', reserves: 0 } as Business }
  b.office = { last: { sales: 100 } } as typeof b.office
  b.merchants = 0
  const depot = { b, funding: { revision: 0 }, closed: false, eligible: true } as Depot
  // 現金の審査額は直接与え、銀行の枠から切り離す。
  const order = (left: number, budget: number, cash: number, rest: Partial<Request> = {}) =>
    ({ ...lot(left, budget, cash, 0), depot, bid: 10, idleAt: -1, ...rest }) as Request
  return { w, b, depot, order }
}

it('stops bidding only when neither cash, budget nor supplier credit can pay', () => {
  const { w, b, depot, order } = buyer()
  // 予算がなくても、現金で払い切れない分は後払いで買える。
  expect(unfunded(w, order(5, 0, 49), item)).toBe(false)
  // 買値で全量を払える現金があれば、後払いの対象になる不足は生じない。
  expect(unfunded(w, order(5, 0, 51), item)).toBe(true)
  expect(unfunded(w, order(5, 1, 51), item)).toBe(false)
  // 現金がなければ、予算が残っていても後払いだけが頼り。
  expect(unfunded(w, order(5, 9, 0), item)).toBe(false)
  b.office!.last!.sales = 0
  expect(unfunded(w, order(5, 9, 0), item)).toBe(true)
  expect(unfunded(w, order(5, 0, 49), item)).toBe(true)
  // 食料は援助を受けられる。閉鎖中の窓口にも再開の採算を示す。
  expect(unfunded(w, order(5, 9, 0), 3)).toBe(false)
  depot.closed = true
  expect(unfunded(w, order(5, 0, 51), item)).toBe(false)
  depot.closed = false
  depot.eligible = false
  expect(unfunded(w, order(5, 9, 51), item)).toBe(true)
})

it('checks every linked lot and wakes the order when its funds change', () => {
  const { w, b, depot, order } = buyer()
  const head = order(5, 0, 51, { nextLot: order(5, 1, 51) })
  expect(unfunded(w, head, item)).toBe(false)
  const tail = head.nextLot!
  tail.columns.left[tail.id] = 0
  expect(unfunded(w, head, item)).toBe(true)
  // 同じ銀行の別の決済で現金が減ると、不足分を後払いで買えるようになる。
  depot.funding.revision++
  head.columns.cash[head.id] = 20
  head.columns.fundsAt[head.id] = depot.funding.revision
  expect(unfunded(w, head, item)).toBe(false)
  expect(b.merchants).toBe(0)
})

it('drops a bid before quoting only if no later sale can fund it', () => {
  const { w, b, depot, order } = buyer()
  // 現金が十分な間だけ買えない注文は、あとで買えるようになり得る。
  expect(excluded(w, order(5, 0, 51), item)).toBe(false)
  b.office!.last!.sales = 0
  expect(excluded(w, order(5, 0, 51), item)).toBe(true)
  // 予算が残る注文は、販売代金が入れば買える。
  expect(excluded(w, order(5, 1, 0), item)).toBe(false)
  expect(excluded(w, order(5, 0, 51), 3)).toBe(false)
  depot.closed = true
  expect(excluded(w, order(5, 0, 51), item)).toBe(false)
  depot.closed = false
  depot.eligible = false
  expect(excluded(w, order(5, 1, 51), 3)).toBe(true)
})
