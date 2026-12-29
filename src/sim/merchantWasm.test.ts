import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { coldWorld } from './index'
import { openBank } from './credit'
import { payFunds } from './equity'
import { settleMerchants, remit } from './invoices'
import { merchantFlow } from './merchantOffice'
import { settlePorts } from './merchantWasm'
import { closeExternal } from './externalCredit'

it('settles mixed cargo, wages and secured imports before paying a foreign creditor', () => {
  const w = coldWorld(3)
  const a = w.bases.b0,
    b = w.bases.b1
  const row = () => Array<number>(40).fill(0)
  const seller = b.ownerId,
    buyer = a.ownerId
  const key = seller + '|' + buyer
  w.external = {
    debts: {
      [a.id]: [
        {
          seller,
          buyer,
          kind: 'loan',
          from: b.id,
          due: w.day + 1,
          balance: 70,
        },
        {
          seller,
          buyer,
          kind: 'credit',
          from: b.id,
          due: w.day - 270,
          balance: 1000,
        },
      ],
    },
    pairs: {
      [key]: {
        seller,
        buyer,
        repaid: 0,
        publicLoss: 0,
        loss: 0,
        credit: 1000,
        loan: 70,
        procurement: 0,
        gift: 0,
      },
    },
    bills: {},
    committed: {},
  }
  for (const site of [a, b]) {
    site.merchants = 0
    site.businesses = {
      商社: {
        state: '稼働',
        reason: '',
        rate: 1,
        reserves: 5,
        payroll: 3,
        losses: 0,
        profit: 0,
      },
    }
    merchantFlow(site).purchases = 1
    site.plant!.used = row()
    site.plant!.salePrice = row()
    site.plant!.ownSales = 0
  }
  a.plant!.salePrice![2] = 10
  a.plant!.used[2] = 7
  a.enterpriseStock = {
    quantity: row(),
    value: row(),
    shipped: row(),
    loaded: row(),
    landed: row(),
    paid: row(),
    aboard: row(),
    transit: row(),
    transitValue: row(),
  }
  const s = a.enterpriseStock
  s.shipped[2] = 2
  s.loaded![2] = 1
  s.landed![2] = 5
  s.paid![2] = 5
  s.aboard![2] = 3
  s.transit![2] = 2
  s.transitValue![2] = 20
  const bank = (w.factions[buyer].bank = openBank())
  bank.loans = 50
  bank.book.push({
    base: a.id,
    name: '港の商社',
    balance: 50,
    principal: 50,
    merchant: 10,
    stake: 0,
    rate: 0.1,
    age: 1,
    missed: 0,
    imports: [{ due: w.day, amount: 40 }],
  })
  const ref = structuredClone(w)
  for (const site of [ref.bases.b0, ref.bases.b1]) {
    settleMerchants(site, ref.factions[site.ownerId], ref)
    payFunds(ref, site)
    remit(ref, site)
  }
  closeExternal(ref)
  const engine = testEngine()
  setEngine(engine)
  try {
    settlePorts(engine.world!, w, [a, b], () => {})
    expect(b.businesses!.商社.reserves).toEqual(2)
    closeExternal(w)
  } finally {
    setEngine(undefined)
  }
  expect(engine.world!.counts[166]).toBe(1)
  expect(engine.world!.counts[167]).toBe(1)
  expect(w.external!.pairs[key].loss).toBeGreaterThan(0)
  expect(w.external!.pairs[key].repaid).toBeGreaterThan(0)
  expect(w.external).toEqual(ref.external)
  expect(bank).toEqual(ref.factions[buyer].bank)
  expect(a).toEqual(ref.bases.b0)
  expect(b).toEqual(ref.bases.b1)
})
