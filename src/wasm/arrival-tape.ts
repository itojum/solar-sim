// Only the Node recorder observes the reference world. Each port supplies
// movements since its previous inspection, never the resulting invoice.
import type { Base, World } from '../sim/types'
import type { Contract } from '../sim/commerce'
import {
  open,
  stock,
  displaced,
  processedInput,
  storeGoal,
} from '../sim/portQuotes'
import { tariff } from '../sim/tariff'
import { dockShortage } from '../sim/dockParts'
import { factoryFor } from '../sim/factories'
import { available } from '../sim/importFunds'
import { retention } from '../sim/products'

type Load = { after: boolean; input: number[]; expected: number[] }
export function observeArrivals(w: World, local: Base) {
  const ids = new Map([[local.id, 0]])
  const cash = new Map<Base, number>()
  const stocks = new Map<Base, number[]>()
  let serial = 0,
    tickets = 0
  const freight = new WeakMap<Contract, number>()
  let operations: number[] = [],
    results: number[] = [],
    kinds: number[] = []

  let rows: Load[] = []
  let pending:
    | { from: Base; to: Base; item: number; input: number[]; reserves: number }
    | undefined
  let after = false,
    prior: number[] = [],
    before: number[] = []
  function id(b: Base) {
    if (!ids.has(b.id)) ids.set(b.id, ids.size)
    return ids.get(b.id)!
  }
  function held(b: Base, item: number) {
    return open(b) ? stock(b, item) : (b.plant?.stock[item] ?? 0)
  }
  function row(b: Base) {
    if (b === local) return prior
    if (!stocks.has(b)) stocks.set(b, Array(40).fill(0))
    return stocks.get(b)!
  }
  const banks = new Map<object, { index: number; cash: number }>()
  const hooks = {
    decision(
      kind: number,
      input: number[],
      expected: number[],
      bank?: { cash: number },
    ) {
      if (bank) {
        const last = banks.get(bank) ?? { index: banks.size, cash: 0 }
        input[kind === 1 ? 18 : kind === 2 ? 4 : 0] -= last.cash
        input.unshift(last.index)
        banks.set(bank, { index: last.index, cash: bank.cash })
      }
      if (input.some(Number.isNaN) || expected.some((v) => !Number.isFinite(v)))
        throw Error('判断値が不正です ' + kind)
      operations.push(kind, input.length)
      for (const v of input) operations.push(v)
      for (const v of expected) results.push(v)
      kinds.push(kind)
    },
    dispatch(from: Base, to: Base, c: Contract) {
      if (freight.has(c)) throw Error('二重出荷です')
      const ticket = ++tickets
      freight.set(c, ticket)
      const i = c.item,
        a = from.merchants ?? 0,
        b = to.merchants ?? 0
      const h = held(from, i)
      const input = [
        ++serial,
        id(from),
        id(to),
        i,
        a - (cash.get(from) ?? 0),
        b - (cash.get(to) ?? 0),
        h - row(from)[i],
        0,
        c.quantity,
        c.unitPrice,
        ...Array(17).fill(0),
        1,
        ticket,
      ]
      rows.push({
        after,
        input,
        expected: [0, 0, 0, 0, h - c.quantity, a, b, 0],
      })
      row(from)[i] = h - c.quantity
      cash.set(from, a)
      cash.set(to, b)
    },
    arriving(
      from: Base,
      to: Base,
      c: Contract,
      seller: string,
      success: boolean,
      fixed: boolean,
      days: number,
    ) {
      if (pending) throw Error('貨物検査が重複しました')
      const i = c.item,
        p = to.plant,
        x = from.businesses?.商社
      const rate = tariff(w, seller, to.ownerId, i)
      const prepaid = c.prepaid ?? 0
      const factory = factoryFor(i)
      const maker = factory ? from.businesses?.[factory] : undefined
      const refund = c.purchase
        ? Math.min(prepaid, c.purchase.value)
        : c.segregated
          ? 0
          : maker
            ? Math.max(0, prepaid - Math.max(0, maker.reserves))
            : prepaid
      const input = [
        ++serial,
        id(from),
        id(to),
        i,
        (from.merchants ?? 0) - (cash.get(from) ?? 0),
        (to.merchants ?? 0) - (cash.get(to) ?? 0),
        held(to, i) - row(to)[i],
        Number(
          success &&
            open(to) &&
            to.ownerId === c.buyer &&
            Number.isFinite(rate),
        ),
        c.quantity,
        c.unitPrice,
        retention(i, days),
        Number.isFinite(rate) ? rate : 0,
        open(to) && processedInput(i) ? storeGoal(to, i) : (p?.target[i] ?? 0),
        open(to) ? displaced(to, i) : 0,
        processedInput(i) ? (p?.productionCost?.[i] ?? 0) : 0,
        c.dockBid && open(to) ? dockShortage(to, i) : 0,
        c.dockBid ?? 0,
        p?.price[i] ?? 0,
        c.resale ? (c.importCr ?? 0) : -1,
        c.escrow ?? -1,
        prepaid,
        Number(fixed),
        Number(!!c.purchase),
        refund,
        from.plant?.salePrice?.[i] || from.plant?.price[i] || 0,
        x?.state === '閉鎖' ? 0 : available(from),
        c.cost,
        0,
        freight.get(c) ?? 0,
      ]
      pending = { from, to, item: i, input, reserves: x?.reserves ?? 0 }
    },
    arrived() {
      if (!pending) throw Error('未記録の貨物です')
      const { from, to, item, input, reserves } = pending
      const d = w.unposted!.at(-1)!
      if (d.from !== from.id || d.to !== to.id || d.item !== item)
        throw Error('取引の記録順が一致しません')
      const a = from.merchants ?? 0,
        b = to.merchants ?? 0,
        h = held(to, item)
      cash.set(from, a)
      cash.set(to, b)
      row(to)[item] = h
      rows.push({
        after,
        input,
        expected: [
          d.quantity,
          d.value,
          d.tariff,
          d.profit,
          h,
          a,
          b,
          reserves - (from.businesses?.商社?.reserves ?? 0),
        ],
      })
      pending = undefined
    },
  }
  return {
    hooks,
    start(current: number[]) {
      prior = current.slice()
      after = false
      rows = []
      operations = []
      results = []
      kinds = []
    },
    close(opening: number[], closing: number[]) {
      before = opening.map((v, i) => v - prior[i])
      prior = closing.slice()
      after = true
    },
    end(end: number[]) {
      if (pending) throw Error('未決済の取引があります')
      const delta = end.map((v, i) => v - prior[i])
      return {
        rows,
        operations: new Float64Array(operations),
        results,
        kinds,
        movement: after
          ? [...before, ...delta]
          : [...delta, ...Array(40).fill(0)],
      }
    },
  }
}
