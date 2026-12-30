import { expect, it } from 'vitest'
import type { Base, Business, World } from './types'
import {
  invalidateWorkplaces,
  operatingSites,
  withWorkplaces,
  withWorkplaceDay,
  workplaces,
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

it('checks a replacement and a changed order between closings, including nested runs', () => {
  const a = { workers: 2 } as Business
  const b = { workers: 4 } as Business
  const books: Record<string, Business> = { a, b }
  const base = Object.assign({} as Base, { businesses: books })
  withWorkplaces(() => {
    expect(operatingSites(base).map((row) => row.shop)).toEqual([a, b])
    const other = Object.assign({} as Base, { businesses: { a } })
    withWorkplaces(() => {
      expect(operatingSites(other)).toHaveLength(1)
    })
    expect(operatingSites(base)).toHaveLength(2)
  })
  delete books.a
  books.a = { ...a }
  withWorkplaces(() => {
    const rows = operatingSites(base)
    expect(rows.map((row) => row.name)).toEqual(['b', 'a'])
    expect(rows[1].shop).toBe(books.a)
  })
})

it('shares only membership between closes and checks again after changes or day jumps', () => {
  const w = { day: 30 } as World
  let scans = 0
  const books = new Proxy({ a: { workers: 1 } as Business }, {
    ownKeys(target) {
      scans++
      return Reflect.ownKeys(target)
    },
  })
  const base = { businesses: books, plots: { a: cooperative(5) } } as unknown as Base
  function visit(day: number) {
    w.day = day
    withWorkplaceDay(w, day % 30, 1, () => {
      expect(workplaces(books)[0].shop).toBe(books.a)
      expect(operatingSites(base)[0].plot).toBe(base.plots!.a)
    })
  }
  visit(30)
  const first = scans
  base.plots!.a = cooperative(6)
  books.a.workers = 5
  visit(31)
  visit(32)
  expect(scans).toBe(first)
  books.a = { workers: 7 } as Business
  invalidateWorkplaces(books)
  visit(33)
  expect(scans).toBeGreaterThan(first)
  books.a = { workers: 8 } as Business
  visit(59)
  books.a = { workers: 9 } as Business
  visit(60)
})
