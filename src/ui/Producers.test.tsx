import { ProducerRanks } from './Accounts'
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

it('shows the top three producers and a selected country outside them', () => {
  const world = createWorld(2026)
  const bases = Object.values(world.factions)
    .slice(0, 5)
    .map((f, i) => {
      const base = structuredClone(world.bases.b0)
      base.ownerId = f.id
      base.plant!.made[6] = 5 - i
      return base
    })
  const render = () =>
    renderToStaticMarkup(
      <ProducerRanks
        world={world}
        bases={bases}
        item={6}
        nation={bases[4].ownerId}
      />,
    )
  expect(render()).toContain('3位')
  expect(render()).not.toContain('4位')
  expect(render()).toContain('5位')
  expect(render()).toContain('（自国）')
  bases[4].plant!.made[6] = 0
  expect(render()).toContain('自国は生産なし')
})
