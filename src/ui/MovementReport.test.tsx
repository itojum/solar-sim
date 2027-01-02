import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { move } from '../sim/migration'
import { MovementReport } from './MovementReport'

it('renders the selected routes, host and missing history instead of a zero', () => {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1
  move(w, a, b, 34)
  const html = () =>
    renderToStaticMarkup(
      <MovementReport w={w} scope="base" id={a.id} years={0} />,
    )
  expect(html()).toContain('翌年から')
  w.day += 366
  const report = html()
  expect(report).toContain('地上移住の純移動')
  expect(report).toContain('-34人')
  expect(report).toContain(b.name)
  expect(report).toContain(w.factions[b.ownerId].name)
  delete w.movementHistory
  expect(html()).toContain('未集計')
  expect(html()).not.toContain('地上移住の純移動')
})
