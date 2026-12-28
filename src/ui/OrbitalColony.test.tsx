import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { orbitFixture } from '../sim/orbitalFixture'
import { staffOrbit } from '../sim/orbitalHabitat'
import { bodyPopulation, bodySummary } from '../sim/bodyStats'
import { total } from './common'
import { OrbitalColony } from './OrbitalColony'

it('includes crew once in body history and distinguishes revenue and spending', () => {
  const { w, d, p } = orbitFixture()
  const pop = bodyPopulation(w).earth,
    world = total(w)
  expect(renderToStaticMarkup(<OrbitalColony w={w} b={p} />)).toBe('')
  d.colony = {
    since: w.day - 1,
    modules: 1,
    peak: 10,
    residents: 10,
    expansions: 0,
    contractions: 0,
    idle: 0,
    surplus: 0,
    sales: 20,
    outlay: 50,
    lifts: 2,
    propellant: 5,
    metered: 0,
    lastMargin: 0,
  }
  staffOrbit(w, p, { jobs: 10, wage: 1, rent: 0 })
  expect(bodyPopulation(w).earth).toBe(pop)
  expect(bodySummary(w, 'earth').residents).toBe(pop)
  expect(total(w)).toBe(world)
  const html = renderToStaticMarkup(<OrbitalColony w={w} b={p} />)
  expect(html).toContain('10人 / 10人')
  expect(html).toContain('送電料収入')
  expect(html).toContain('建設・補給・給与・運営支出')
  expect(html).not.toContain('NaN')
})
