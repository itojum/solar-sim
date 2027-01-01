import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { createWorld } from '../sim'
import { OccupationPanel } from './OccupationPanel'

it('weights vacancies across sites and excludes subsistence farmers from payroll jobs', () => {
  const b = createWorld(2026).bases.b0
  const bases = [b, structuredClone(b)]
  for (const site of bases) {
    const o = site.occupations!
    o.employed.fill(0)
    o.employed[0] = 500
    o.employed[1] = site === b ? 90 : 810
    o.vacancies.fill(0)
    o.vacancies[1] = 50
    o.positions = site === b ? 600 : 900
    o.staffingGap = o.positions - o.employed[1]
  }
  const html = renderToStaticMarkup(<OccupationPanel bases={bases} rate={1} />)
  expect(html).toContain('欠員率 <b>10%</b>')
  expect(html).toContain('操業上の不足率 <b>40%</b>')
})
