import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { coldWorld, createWorld, intervene, relationKey } from '../sim'
import { YEAR } from '../sim/core'
import { livingStandard } from '../sim/living'
import { Sovereignty } from './Sovereignty'
import { Living } from './Living'

it('weights quality of life by actual residents and does not grade empty facilities', () => {
  const w = coldWorld(2026)
  const a = {
    ...w.bases.b0,
    population: 100,
    capacity: 200,
    basicCoverage: 1,
    welfare: 1,
    damage: 0,
    maintenancePaid: 1,
  }
  const b = {
    ...a,
    population: 300,
    basicCoverage: 0,
    welfare: 0,
    capacity: 150,
    damage: 1,
  }
  const score = livingStandard([a])!.score
  expect(score).toBeGreaterThan(70)
  expect(score).toBeLessThan(90)
  expect(livingStandard([{ ...a, basicCoverage: 0 }])?.score).toBe(0)
  expect(
    livingStandard([{ ...a, basicCoverage: 0.5 }])!.score,
  ).toBeLessThanOrEqual(50)
  expect(livingStandard([a, b])?.score).toBeCloseTo(score / 4)
  expect(livingStandard([{ ...b, unmanned: true }])).toBeUndefined()
  expect(renderToStaticMarkup(<Living bases={[a, b]} />)).toContain(
    (score / 4).toFixed(1),
  )
})
it('shows the active ruler, waiting period, and successor even after a save round trip', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    a = w.factions.f1
  w.relations[relationKey(a.id, f.id)] = 92
  a.values = { ...f.values, autonomy: 15 }
  a.bilateral = { f0: 1e6 }
  a.accounts!.gdp = 1e6
  const html = (id: string) => {
    const copy = JSON.parse(JSON.stringify(w))
    return renderToStaticMarkup(
      <Sovereignty
        f={copy.factions[id]}
        w={copy}
        goNation={() => {}}
        send={() => {}}
      />,
    )
  }
  expect(html(f.id)).toContain('属国化を要求')
  intervene(w, { kind: 'vassalize', target: a.id, other: f.id })
  expect(html(a.id)).toContain(f.name)
  expect(html(f.id)).toContain('従属期間10年以上が必要')
  w.day += Math.ceil(11 * YEAR)
  expect(html(f.id)).toContain('合併可能')
  intervene(w, { kind: 'merge', target: a.id, other: f.id })
  expect(html(a.id)).toContain('合併済み')
  expect(html(f.id)).toContain('合併・継承した国')
  expect(html(a.id)).not.toContain('属国化を要求')
})
