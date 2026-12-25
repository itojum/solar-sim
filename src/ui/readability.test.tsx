import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { axisNumbers, creditAmount, fineAmount, remaining } from './credits'
import { verdict, type Level, type Signal } from './briefing'
import {
  detailPages,
  pageGroups,
  sections,
  statisticsPages,
} from './navigation'
import type { Section } from './navigation'
import { Combo } from './Combo'

it('writes a plain zero for amounts that round away and bounds stock days', () => {
  expect(creditAmount(0.00002)).toBe('0')
  expect(creditAmount(-0.004)).toBe('0')
  expect(creditAmount(721.41)).toBe('721.41')
  expect(creditAmount(494123456789)).toBe('4,941億')
  expect(fineAmount(0.0000642)).toBe('0.0000642')
  expect(fineAmount(1e-9)).toBe('0')
  expect(remaining(45.2)).toBe('45日')
  expect(remaining(1000)).toBe('約2.7年')
  expect(remaining(8.1e12)).toBe('10年以上')
  expect(remaining(Infinity)).toBe('―')
  expect(axisNumbers([0, 25e8, 50e8])).toEqual(['0', '25億', '50億'])
})
it('leads with the worst signal and names it', () => {
  const signal = (label: string, level?: Level): Signal => ({
    key: 'jobs',
    label,
    value: '',
    level,
    band: '',
  })
  expect(verdict([signal('失業率', 'good')]).word).toBe('順調')
  expect(
    verdict([signal('失業率', 'warn'), signal('戦争', 'good')]).text,
  ).toContain('失業率')
  expect(
    verdict([signal('失業率', 'warn'), signal('戦争', 'bad')]),
  ).toMatchObject({ word: '危機' })
  expect(verdict([signal('失業率')]).word).toBe('判定前')
})
it('places every page in exactly one navigation group', () => {
  for (const section of Object.keys(sections) as Section[])
    for (const detail of [true, false]) {
      const pages = detail ? detailPages(section) : statisticsPages(section)
      if (!pages.length) continue
      const grouped = pageGroups(section, detail).flatMap((g) => [...g.pages])
      expect(grouped.toSorted()).toEqual([...pages].toSorted())
    }
})
it('keeps a closed switcher from repeating the subject already in the heading', () => {
  const html = renderToStaticMarkup(
    <Combo value="b" closedLabel="国を変更" onChange={() => {}}>
      <option value="a">甲国</option>
      <option value="b">乙国</option>
    </Combo>,
  )
  expect(html).toContain('国を変更')
})
