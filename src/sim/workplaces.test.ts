import { WorkplaceColumns, closedState, setState, setWorkers, stateCode } from './workplaceColumns'
import { expect, it } from 'vitest'
import type { Base, Business } from './types'
import {
  invalidateWorkplaces,
  operatingSites,
  withWorkplaces,
} from './workplaces'
import { cooperative } from './plots'

it('shares live plots until a workplace is replaced and relinks next month', () => {
  const books = { A: { workers: 2 } as Business }
  const plots = { A: cooperative(5) }
  const base = Object.assign({} as Base, { businesses: books, plots })
  withWorkplaces(() => {
    const row = operatingSites(base)[0]
    plots.A.pledged = 3
    expect(operatingSites(base)[0].plot?.pledged).toBe(3)
    books.A = { workers: 4 } as Business
    plots.A = cooperative(6)
    invalidateWorkplaces(books)
    expect(operatingSites(base)[0].shop).not.toBe(row.shop)
    expect(operatingSites(base)[0].plot).toBe(plots.A)
  })
  plots.A = cooperative(7)
  withWorkplaces(() => {
    expect(operatingSites(base)[0].plot).toBe(plots.A)
  })
})

it('relinks live employment after binding, growth and slot reuse', () => {
  const store = new WorkplaceColumns()
  const shop = { workers: 7, state: '稼働' } as Business
  const base = { businesses: { A: shop } } as unknown as Base
  const slot = { id: 0, name: 'A', shop, generation: 1 }
  withWorkplaces(() => {
    expect(operatingSites(base)[0].employment).toBeUndefined()
    store.bind(slot)
  })
  withWorkplaces(() => {
    const row = operatingSites(base)[0].employment!
    store.bind({ id: 4096, generation: 1, name: 'B' })
    setWorkers(shop, 8, row)
    setState(shop, '閉鎖', row)
    expect(operatingSites(base)[0].employment).toBe(row)
    expect(row.columns.workers[row.id]).toBe(8)
    expect(stateCode(shop)).toBe(closedState)
    store.release(slot)
    store.bind({ ...slot, generation: 2, shop: { workers: 9 } as Business })
  })
  withWorkplaces(() => {
    expect(operatingSites(base)[0].employment).toBeUndefined()
    expect(shop.workers).toBe(8)
    expect(stateCode(shop)).toBe(closedState)
    expect(stateCode()).toBe(0)
  })
})
