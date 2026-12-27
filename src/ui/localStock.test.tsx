import { rations } from '../sim/materialId'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LocalStock } from './Detail'
import { createWorld } from '../sim'
import { larder } from '../sim/spoilage'
it('shows only the selected country on the selected body, including its own local locked stock', () => {
  const w = createWorld(2026)
  const [a, b, c, d] = Object.values(w.bases)
  for (const base of [a, b, c, d]) base.ownerId = 'f0'
  a.bodyId = b.bodyId = d.bodyId = 'mars'
  d.ownerId = 'f1'
  a.stock.metal = 20
  b.stock.metal = 31
  b.blockade = 'f1'
  c.stock.metal = 38
  d.stock.metal = 97
  const html = renderToStaticMarkup(
    <LocalStock w={w} body="mars" id="f0" select={() => {}} />,
  )
  expect(html).toContain('<strong>51</strong>')
  expect(html).not.toContain(w.factions.f2.name)
  // A closed Combo renders only the selected label. Render each country
  // explicitly so the assertion also checks the second country's stock.
  expect(html).toContain(w.factions.f0.name)
  expect(html).not.toContain('<strong>97</strong>')
  const other = renderToStaticMarkup(
    <LocalStock w={w} body="mars" id="f1" select={() => {}} />,
  )
  expect(other).toContain(w.factions.f1.name)
  expect(other).toContain('<strong>97</strong>')
  expect(other).not.toContain('<strong>51</strong>')
  expect(other).not.toContain(w.factions.f2.name)
})
it('shows how long the stored food lasts and how much of it decays', () => {
  const w = createWorld(2026)
  const html = renderToStaticMarkup(
    <LocalStock w={w} body="earth" id="f0" select={() => {}} />,
  )
  expect(html).toMatch(/約\d+日で使い切るか腐敗（\d+%が腐敗）/)
  expect(html).not.toMatch(/NaN|Infinity|undefined/)
  for (const b of Object.values(w.bases))
    if (b.ownerId === 'f0') b.stock.food = 0
  expect(
    renderToStaticMarkup(
      <LocalStock w={w} body="earth" id="f0" select={() => {}} />,
    ),
  ).not.toContain('食料の期限')
})
it('shows preserved food in the live view, whose frames leave the plant out', () => {
  const w = createWorld(2026)
  w.bases.b0.plant!.stock[31] = 1000000
  const view = () =>
    renderToStaticMarkup(
      <LocalStock w={w} body="earth" id="f0" select={() => {}} />,
    )
  // The opening market may already have consumed its preserved food.
  for (const b of Object.values(w.bases))
    if (b.ownerId === 'f0' && b.bodyId === 'earth')
      b.plant!.stock[rations] = 125
  const full = view()
  expect(full).not.toContain('加工食品は 0')
  for (const b of Object.values(w.bases)) {
    b.larder = larder(b)
    b.plant = undefined
  }
  expect(view()).toBe(full)
})
