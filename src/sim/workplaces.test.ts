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
