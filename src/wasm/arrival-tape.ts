import * as jobFields from '../sim/workplaceColumns'
import { bodyIndex } from './navigation'
import { resources } from '../sim/core'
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
    tickets = 1
  const freight = new WeakMap<Contract, number>()
  let operations: number[] = [],
    results: number[] = [],
    ends: number[] = [],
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
  // A large debit may nearly exhaust a port. Preserve the low part of
  // the *external* change before evaluating any shipment or receipt.
  function movement(b: Base) {
    const previous = cash.get(b) ?? 0
    const opening = b.merchants ?? 0
    const change = opening - previous
    return [change, opening - (previous + change)]
  }
  const banks = new Map<
    object,
    { index: number; cash: number; loans: number; funding: number }
  >()
  let surface: { from: Base; to: Base; c: Contract; rate: number } | undefined
  const trucks = new WeakMap<object, number>()
  const priorValues = new Map<
    object,
    Map<number, { index: number; value: number }>
  >()
  let slots = 0
  let quoted = 0
  const offers = new WeakMap<Contract, { index: number; price: number }>()
  const hooks = {
    quote(c?: Contract) {
      quoted++
      if (c) offers.set(c, { index: quoted, price: c.unitPrice })
    },
    freight(from: string, to: string, input: number[], result: number[]) {
      hooks.decision(18, [bodyIndex(from), bodyIndex(to), ...input], result)
    },
    route(
      from: string,
      to: string,
      day: number,
      limit: number,
      best: { depart: number; arrive: number; dv: number } | null,
    ) {
      hooks.decision(
        8,
        [bodyIndex(from), bodyIndex(to), day, limit],
        best ? [best.depart, best.arrive, best.dv] : [-1, -1, -1],
      )
    },
    groundDispatch(
      from: Base,
      to: Base,
      item: number,
      quantity: number,
      unitPrice: number,
      cost: number,
      days: number,
      rate: number,
    ) {
      const c = { item, quantity, unitPrice, cost, buyer: to.ownerId }
      surface = { from, to, c, rate }
      hooks.dispatch(from, to, c, days <= 30, true)
    },
    truck(parcel: object) {
      trucks.set(parcel, freight.get(surface!.c)!)
      surface = undefined
    },
    groundReceipt() {
      const { from, to, c, rate } = surface!
      hooks.arriving(from, to, c, from.ownerId, true, true, 0, {
        rate,
        invoice: -1,
        immediate: true,
      })
      surface = undefined
    },
    truckReceipt(
      from: Base,
      to: Base,
      parcel: {
        item: number
        quantity: number
        price: number
        cost: number
        invoice: number
        escrow?: number
      },
      load: { seller: string; buyer: string; arrive: number; depart: number },
      success: boolean,
    ) {
      const c = { ...parcel, unitPrice: parcel.price, buyer: load.buyer }
      freight.set(c, trucks.get(parcel) ?? 0)
      hooks.arriving(
        from,
        to,
        c,
        load.seller,
        success,
        true,
        load.arrive - load.depart,
        {
          rate: tariff(w, load.seller, load.buyer, c.item),
          invoice: parcel.invoice,
          immediate: false,
        },
      )
    },
    decision(
      kind: number,
      input: number[],
      expected: number[],
      bank?: { cash: number; loans: number; funding?: number },
      account?: object,
      item = -1,
    ) {
      if (account) {
        let values = priorValues.get(account)
        if (!values) priorValues.set(account, (values = new Map()))
        const slot = values.get(item) ?? { index: slots++, value: 0 }
        const col = kind === 5 ? 9 : kind === 2 ? 0 : 1
        const opening = input[col]
        const change = opening - slot.value
        input[col] = change
        input.push(slot.index, opening - (slot.value + change))
        slot.value = expected[kind === 1 ? 1 : 0]
        values.set(item, slot)
      }
      if (bank) {
        const last = banks.get(bank) ?? {
          index: banks.size,
          cash: 0,
          loans: 0,
          funding: 0,
        }
        if (kind !== 15)
          input[kind === 1 ? 18 : kind === 2 ? 4 : 0] -= last.cash
        if (kind === 10 || kind === 14 || kind === 16) {
          input[kind === 10 ? 2 : kind === 14 ? 4 : 1] -= last.loans
          if (kind !== 14) input[kind === 10 ? 3 : 2] -= last.funding
        }
        input.unshift(last.index)
        banks.set(bank, {
          index: last.index,
          cash: bank.cash,
          loans: [10, 14, 15, 16].includes(kind) ? bank.loans : last.loans,
          funding: [10, 15, 16].includes(kind)
            ? (bank.funding ?? 0)
            : last.funding,
        })
      }
      if (input.some(Number.isNaN) || expected.some((v) => !Number.isFinite(v)))
        throw Error('判断値が不正です ' + kind)
      operations.push(kind, input.length)
      for (const v of input) operations.push(v)
      for (const v of expected) results.push(v)
      kinds.push(kind)
      ends.push(results.length)
    },
    dispatch(
      from: Base,
      to: Base,
      c: Contract,
      immediate = false,
      ground = false,
    ) {
      const o = offers.get(c)
      if (!ground && !o) throw Error('契約のない出荷です')
      hooks.decision(17, o ? [quoted - o.index, c.unitPrice - o.price] : [], [])
      if (freight.has(c)) throw Error('二重出荷です')
      const ticket = immediate ? 1 : ++tickets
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
        ...movement(from),
        ...movement(to),
        h - row(from)[i],
        0,
        0,
        0,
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
      surface?: { rate: number; invoice: number; immediate: boolean },
    ) {
      if (pending) throw Error('貨物検査が重複しました')
      const i = c.item,
        p = to.plant,
        x = from.businesses?.商社
      const rate = surface?.rate ?? tariff(w, seller, to.ownerId, i)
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
        ...movement(from),
        ...movement(to),
        held(to, i) - row(to)[i],
        Number(
          success &&
            open(to) &&
            to.ownerId === c.buyer &&
            Number.isFinite(rate),
        ),
        freight.has(c) ? 0 : c.quantity,
        freight.has(c) ? 0 : c.unitPrice,
        retention(i, days),
        Number.isFinite(rate) ? rate : 0,
        surface
          ? i < 5 && !surface.immediate
            ? to.reserves[resources[i]]
            : Number.MAX_VALUE
          : open(to) && processedInput(i)
            ? storeGoal(to, i)
            : (p?.target[i] ?? 0),
        !surface && open(to) ? displaced(to, i) : 0,
        processedInput(i) ? (p?.productionCost?.[i] ?? 0) : 0,
        c.dockBid && open(to) ? dockShortage(to, i) : 0,
        c.dockBid ?? 0,
        p?.price[i] ?? 0,
        surface ? surface.invoice : c.resale ? (c.importCr ?? 0) : -1,
        c.escrow ?? -1,
        prepaid,
        Number(fixed),
        Number(!!c.purchase),
        refund,
        from.plant?.salePrice?.[i] || from.plant?.price[i] || 0,
        jobFields.state(x) === '閉鎖' ? 0 : available(from),
        c.cost,
        surface ? (surface.immediate ? 2 : 3) : 0,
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
      ends = []
    },
    close(opening: number[], closing: number[]) {
      before = opening.map((v, i) => v - prior[i])
      prior = closing.slice()
      after = true
    },
    end(end: number[]) {
      if (pending || surface) throw Error('未決済の取引があります')
      const delta = end.map((v, i) => v - prior[i])
      return {
        rows,
        ends,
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
