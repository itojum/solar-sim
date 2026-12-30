import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { cargoFunds } from './cargoFunds'
import {
  fundUntilPayment,
  openBank,
  withCargoAudit,
  withLoanIndex,
} from './credit'
import { factoryFor, factorySites } from './factories'
import { invalidateWorkplaces, withWorkplaces, workplaces } from './workplaces'
import { cooperative, splitLot } from './plots'
import type { World } from './types'

const name = factoryFor(15)!
function site(id: string) {
  const goods = { water: 100, metal: 100, energy: 100, food: 100, fuel: 100 }
  const line = (n: number) => Array<number>(40).fill(n)
  return {
    id,
    ownerId: 'f',
    stock: goods,
    reserves: { ...goods },
    businesses: {
      [name]: {
        state: '稼働',
        rate: 1,
        reserves: 0,
        payroll: 100,
        profit: 10,
        earningsTrend: 40,
        losses: 0,
      },
    },
    plant: {
      price: line(2),
      productionCost: line(1),
      made: line(0),
      stock: line(100),
      inquiries: line(0),
    },
    enterpriseStock: { aboard: line(1), transit: line(1), quantity: line(0) },
  }
}
function fixture() {
  const bank = openBank()
  bank.equity = 1000
  bank.loans = 100
  bank.book.push({
    name,
    base: 'a',
    balance: 100,
    principal: 100,
    rate: 0.03,
    cargo: true,
    missed: 0,
    stake: 0,
    age: 0,
  })
  const a = site('a'),
    b = site('b'),
    c = site('c')
  a.businesses[name].reserves = 150
  const ship = (originId: string, goodsCr: number) => ({
    originId,
    route: { arrive: 40 },
    contract: { item: 15, goodsCr, seller: 'f' },
  })
  return {
    day: 10,
    factions: {
      f: { id: 'f', bank, budget: { finance: { cash: 65 }, trend: 100 } },
    },
    bases: { a, b, c },
    ships: { a: ship('a', 100), b: ship('b', 500), c: ship('c', 500) },
  } as unknown as World
}

function run(
  w: World,
  live?: NonNullable<ReturnType<typeof testEngine>['world']>,
  unrestricted = false,
) {
  const events: unknown[] = []
  withCargoAudit(
    {
      unrestricted,
      draw: (_, b, name, amount) => events.push(['draw', b.id, name, amount]),
      shortage: (b, name) => events.push(['short', b.id, name]),
      settle: (_, amount) => events.push(['repay', amount]),
    },
    () =>
      withLoanIndex(() => {
        const sites = Object.values(w.bases)
        if (!live) {
          for (const b of sites) fundUntilPayment(b, w.factions[b.ownerId])
          return
        }
        const { rows, positions, post } = cargoFunds(w, sites)
        const out = live
          .ledger(245, 3 + rows.length, (d) => {
            d.set([rows.length, 0, 0])
            d.set(rows, 3)
          })
          .subarray(3)
        post(out)
        for (const [x, pos] of positions) {
          expect(out[pos.reserves]).toBe(x.reserves)
          expect(out[pos.advanced]).toBe(x.advanced ?? 0)
        }
      }, w),
  )
  return events
}
it('reuses principal repaid by an earlier site and draws the shared pool only once', () => {
  const w = fixture(),
    ref = structuredClone(w)
  const live = testEngine().world!
  expect(run(w, live)).toEqual(run(ref))
  expect(w).toStrictEqual(ref)
  expect(w.factions.f.bank!.book.map((l) => l.balance)).toEqual([70, 80])
  expect(w.factions.f.budget!.finance!.cash).toBe(15)
  expect(live.counts[245]).toBe(1)
})

it.each(['inquiry', 'unrestricted', 'confirmed', 'crisis', 'missed', 'split'])(
  'matches TS cargo credit and audit events for %s',
  (scenario) => {
    const w = fixture(),
      b = w.bases.a,
      x = b.businesses![name],
      bank = w.factions.f.bank!
    bank.cash = 3000
    x.reserves = 0
    x.payroll = 150
    x.turnoverTrend = 80
    x.advanced = 100
    b.enterpriseStock!.quantity[15] = 20
    b.plant!.inquiries![15] = 10
    if (scenario === 'crisis') bank.crisis = true
    if (scenario === 'missed') bank.book[0].missed = 1
    if (scenario === 'split') {
      const shop = cooperative(15)
      splitLot(shop, '', 'private', 3)
      shop.lots[1].method = '省電力'
      b.plots = { [name]: shop }
    }
    if (
      scenario === 'inquiry' ||
      scenario === 'unrestricted' ||
      scenario === 'confirmed'
    )
      delete w.ships.a
    if (scenario === 'confirmed') {
      b.supplyOrders = Array(40).fill(0)
      b.supplyOrders![15] = 500
      Object.assign(w, {
        lines: { key: { cycle: 90, from: 'a', to: 'b', item: 15 } },
        agreements: {
          key: {
            state: '有効',
            seller: 'f',
            buyer: 'f',
            from: 'a',
            to: 'b',
            item: 15,
            quantity: 300,
            unitPrice: 2,
            deposit: 10,
            interval: 30,
            next: 20,
            expires: 120,
          },
        },
      })
    }
    const ref = structuredClone(w),
      live = testEngine().world!
    const unrestricted = scenario === 'unrestricted'
    expect(run(w, live, unrestricted)).toEqual(
      run(ref, undefined, unrestricted),
    )
    expect(w).toStrictEqual(ref)
  },
)

it('quotes replacements before a later site drains the bank, including sites with no request', () => {
  const w = fixture()
  const { a, b, c } = w.bases
  const empty = { ...c, id: 'empty' }
  const live = testEngine().world!
  withLoanIndex(() => {
    const { rows, limits, post } = cargoFunds(w, [a, empty, b, c])
    const out = live.ledger(245, 3 + rows.length, d => {
      d.set([rows.length, 0, 0])
      d.set(rows, 3)
    })
    post(out.subarray(3))
    expect(limits.get(a)).toBe(80)
    expect(limits.get(empty)).toBe(80)
    expect(limits.get(b)).toBe(0)
    expect(limits.has(c)).toBe(false)
  }, w)
})

it('uses the current supplier for cargo finance after a replacement in the same closing', () => {
  const w = fixture()
  const books = w.bases.a.businesses!
  const old = books[name]
  withWorkplaces(() => {
    expect(factorySites(workplaces(books))[15]!.shop).toBe(old)
    books[name] = { ...old }
    invalidateWorkplaces(books)
    run(w)
  })
  expect(old.reserves).toBe(150)
  expect(books[name].reserves).toBe(120)
  expect(w.factions.f.bank!.book.map((loan) => loan.balance)).toEqual([70, 80])
})

it('keeps raw resource facilities out of factory cargo advances', () => {
  const w = fixture()
  const books = w.bases.b.businesses!
  const mine = books.採掘場 = { ...books[name] }
  w.ships.b.contract!.item = 1
  expect(factorySites(workplaces(books))[1]?.shop).toBe(mine)
  run(w)
  expect(mine.reserves).toBe(0)
  expect(mine.advanced).toBeUndefined()
  expect(w.factions.f.bank!.book.some(l => l.base === 'b')).toBe(false)
})
