import { expect, it } from 'vitest'
import { bookSale, closeAccounts, gdpSnapshot } from './accounts'
import { closeExternal, financeDelivery } from './externalCredit'
import { createWorld, relationKey } from './index'
import { tariff } from './tariff'
import type { Budget } from './budget'
import type { Business } from './types'

it('values the same delivery once under every payment method, including a subsequent default', () => {
  const initial = createWorld(77)
  const from = initial.bases.b0,
    to = initial.bases.b1
  initial.relations[relationKey(from.ownerId, to.ownerId)] = 40
  const bill = 1200 * (1 + tariff(initial, from.ownerId, to.ownerId, 21))
  for (const b of [from, to]) {
    b.merchants = 0
    initial.factions[b.ownerId].budget = {
      revenue: 1e8,
      spending: 100,
      reserves: 1e6,
    } as Budget
    b.businesses!.商社 = {
      state: '稼働',
      reserves: b === from ? 1e5 : 0,
      profit: 0,
      losses: 0,
    } as Business
  }
  let reference
  for (const kind of [
    'cash',
    'credit',
    'gift',
    'procurement',
    'loan',
  ] as const) {
    const w = structuredClone(initial)
    const seller = w.bases[from.id],
      buyer = w.bases[to.id]
    if (kind === 'cash') buyer.merchants = bill
    else
      expect(
        financeDelivery(w, seller, buyer, bill, 0, { kind, limit: bill }),
      ).toBe(true)
    bookSale(w, seller, buyer, 21, 100, 12, 800)
    expect(buyer.merchants).toBeCloseTo(0)
    w.day += 450
    closeExternal(w)
    closeAccounts(w)
    const totals = gdpSnapshot(w)
    if (kind === 'cash') reference = totals
    expect(totals).toEqual(reference)
    expect(w.factions[seller.ownerId].accounts?.exports).toBe(
      w.factions[buyer.ownerId].accounts?.imports,
    )
    if (kind === 'credit' || kind === 'loan') {
      const pair = w.external!.pairs[from.ownerId + '|' + to.ownerId]
      expect(kind === 'loan' ? pair.publicLoss : pair.loss).toBeCloseTo(bill)
    }
  }
})

it('combines import funding and a repeated supplier claim without a second bank draw', async ({ onTestFinished }) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const { openBank } = await import('./credit')
  const { externalOffer } = await import('./externalCredit')
  const initial = createWorld(77)
  const from = initial.bases.b0, to = initial.bases.b1
  initial.relations[relationKey(from.ownerId, to.ownerId)] = 40
  from.merchants = to.merchants = 0
  from.businesses!.商社 = { state: '稼働', reserves: 1000 } as Business
  to.businesses = {}
  to.office = { last: { sales: 1000 } } as typeof to.office
  const bank = initial.factions[to.ownerId].bank = openBank()
  bank.cash = bank.equity = 2000
  function run(w:typeof initial){
    const a=w.bases.b0,b=w.bases.b1
    for(let i=0;i<2;i++){
      b.merchants=0
      const offer=externalOffer(w,a,b,21,1e9)!
      expect(offer.kind).toBe('credit')
      expect(financeDelivery(w,a,b,50,20,offer)).toBe(true)
    }
    return [w.external,w.factions[b.ownerId].bank,a.businesses!.商社,b.merchants]
  }
  const ref=run(structuredClone(initial))
  const e=testEngine()
  setEngine(e)
  onTestFinished(()=>setEngine(undefined))
  expect(run(initial)).toEqual(ref)
  expect(initial.external!.debts[to.id]).toHaveLength(1)
  expect(e.world!.counts[223]).toBe(2)
  expect(e.world!.counts[221]).toBe(0)
})
