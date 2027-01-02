import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { axisNumbers, creditAmount, fineAmount, remaining } from './credits'
import { briefing } from './briefing'
import { Brief } from './Brief'
import { usePages } from './Pages'
import { createWorld, step } from '../sim'
import {
  detailPages,
  partOf,
  sections,
  start,
  statisticsPages,
  topics,
  visit,
} from './navigation'
import type { Section } from './navigation'
import { Combo } from './Combo'

it('writes a plain zero for amounts that round away and bounds stock days', () => {
  expect(creditAmount(0.00002)).toBe('0')
  expect(creditAmount(-0.004)).toBe('0')
  expect(creditAmount(721.41)).toBe('721')
  expect(creditAmount(494123456789)).toBe('4,940億')
  expect(fineAmount(0.0000642)).toBe('0.0000642')
  expect(fineAmount(1e-9)).toBe('0')
  expect(remaining(45.2)).toBe('45日')
  expect(remaining(7.52)).toBe('7.5日')
  expect(remaining(3)).toBe('3日')
  expect(remaining(1000)).toBe('約2.7年')
  expect(remaining(8.1e12)).toBe('10年以上')
  expect(remaining(Infinity)).toBe('―')
  expect(axisNumbers([0, 25e8, 50e8])).toEqual(['0', '25億', '50億'])
})
it('leads each page with figures of its own subject, coloured but never labelled', () => {
  const world = createWorld(2026)
  for (let i = 0; i < 30; i++) step(world)
  const bases = Object.values(world.bases).filter((b) => b.ownerId === 'f0')
  const signals = (page: string, part?: string) =>
    briefing({
      save: { world, version: 4, series: [] },
      section: '国別統計',
      page,
      part,
      id: 'f0',
      bases,
      averaged: false,
    })
  expect(signals('財政', '収支').map((s) => s.key)).toEqual(['budget', 'debt'])
  expect(signals('経済', '雇用').map((s) => s.key)).toEqual(['jobs'])
  // One closing holds no year to compare with, so growth is left out.
  expect(signals('経済', '概況').map((s) => s.key)).not.toContain('growth')
  const normal = signals('財政', '収支')
  expect(renderToStaticMarkup(<Brief signals={normal} />)).toBe('')
  const html = renderToStaticMarkup(
    <Brief signals={[...normal, { ...normal[0], level: 'bad' }]} />,
  )
  expect(html).toContain('data-level="bad"')
  expect(html).not.toContain('data-level="good"')
  expect(html).not.toMatch(/順調|注意|危機|記録なし|判定前/)
})
it('reaches every page from exactly one entry of the side list', () => {
  for (const section of Object.keys(sections) as Section[])
    for (const detail of [true, false]) {
      const pages = detail ? detailPages(section) : statisticsPages(section)
      if (!pages.length) continue
      const list = topics(section, detail)
      const homes = pages.map(
        (page) =>
          list.filter((t) => t.tabs.some((tab) => tab.page === page)).length,
      )
      expect(homes).toEqual(pages.map(() => 1))
      const tabs = list.flatMap((t) =>
        t.tabs.map((tab) => tab.page + '/' + (tab.part ?? '')),
      )
      expect(new Set(tabs).size).toBe(tabs.length)
    }
})
it('keeps the part when only the subject changes and resets it on another page', () => {
  const at = visit(start, {
    section: '国別統計',
    page: '経済',
    nation: 'f0',
    part: '家計',
  })
  expect(partOf(visit(at, { nation: 'f1' }).current)).toBe('家計')
  expect(partOf(visit(at, { page: '財政' }).current)).toBe('収支')
})
it('splits a table of more than ten rows and leaves a shorter one alone', () => {
  const List = ({ count }: { count: number }) => {
    const { rows, pager } = usePages(
      Array.from({ length: count }, (_, i) => i + 1),
      '項目',
    )
    return (
      <>
        {pager}
        {rows.map((n) => (
          <i key={n}>{n}</i>
        ))}
      </>
    )
  }
  const long = renderToStaticMarkup(<List count={11} />)
  expect(long.match(/<i>/g)).toHaveLength(10)
  expect(long).toContain('11件')
  expect(long).toContain('項目の次のページ')
  const short = renderToStaticMarkup(<List count={10} />)
  expect(short.match(/<i>/g)).toHaveLength(10)
  expect(short).not.toContain('ページ')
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
