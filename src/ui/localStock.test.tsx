import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LocalStock } from './Detail'
import { createWorld } from '../sim'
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
