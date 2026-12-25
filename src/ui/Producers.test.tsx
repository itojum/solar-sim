import { expect, it } from 'vitest'
import { createWorld } from '../sim'
import { Producers, shares } from './Producers'
import { renderToStaticMarkup } from 'react-dom/server'
it('groups multiple plants by country, omits imported stock and handles zero output', () => {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  const bases = [a, b, { ...b, id: 'extra', ownerId: a.ownerId }]
  a.plant!.made[6] = 40
  b.plant!.made[6] = 30
  b.plant!.stock[6] = 1000
  const result = shares(w, bases, 6)
  expect(result.total).toBe(100)
  expect(result.rows.map((r) => r.share)).toEqual([0.7, 0.3])
  expect(
    renderToStaticMarkup(<Producers world={w} bases={bases} item={6} />),
  ).toContain('conic-gradient')
  expect(shares(w, [], 6).rows).toHaveLength(0)
})
