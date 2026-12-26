import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, intervene } from '../sim'
import type { HistoryEvent } from '../sim/types'
import { START_DAY } from '../sim/core'
import {
  eventText,
  liveTail,
  matchesKind,
  summary,
  timeline,
  turningPoint,
} from '../worker/history'
import { Chronicle, RecentChronicle } from './Chronicle'
import { GraphEvents } from './GraphEvents'
import { clusters, graphEvents } from './graphMarkers'

function event(
  kind: HistoryEvent['kind'],
  text: string,
  days = 0,
): HistoryEvent {
  return {
    kind,
    text,
    day: START_DAY + days,
    actors: ['f0'],
    bodyId: 'earth',
    byPlayer: false,
  }
}
const noop = () => {}

it('turning points include territorial and treaty changes, failed settlements, and severe economic warnings', () => {
  const records = [
    event('war', '開戦'),
    event('independence', '独立'),
    event('colony', '月に再入植'),
    event('crisis', '火星の開拓が失敗。着陸装置が故障'),
    event('crisis', '補給途絶により放棄された'),
    event('diplomacy', 'AがBの属国となった（首都攻略後の講和条件）'),
    event('diplomacy', 'AがBを合併し、領土・艦隊・資産・債務を継承'),
    event('intervention', 'Aの属国だったBが主権を回復'),
    event('development', '独立運動の兆し'),
    event('development', '自治交渉の機運'),
    event('crisis', 'Aで経済警戒。実質GDPが縮小'),
    event('diplomacy', 'AとBが優遇貿易協定から離脱'),
  ]
  expect(records.every((e) => matchesKind(e, 'important'))).toBe(true)
  expect(
    turningPoint(event('diplomacy', 'AがBからの属国化の要請を拒否')),
  ).toBeUndefined()
  const wreck = event('crisis', '輸送船が航路で遭難')
  expect(matchesKind(wreck, 'crisis')).toBe(true)
  expect(matchesKind(wreck, 'important')).toBe(false)
  expect(matchesKind(event('diplomacy', '緊急関税を発動'), 'important')).toBe(
    false,
  )
  expect(
    timeline([...records, ...Array(2000).fill(wreck)], 'important', true)[0]
      .entries,
  ).toEqual([records[7]])
  expect(
    timeline(records, 'important', false).flatMap((b) => b.entries),
  ).toEqual(records.slice().reverse())
})

it('retains the last intervention and war in the live feed after 200 years of routine records and a reload', () => {
  const w = createWorld(213)
  intervene(w, { kind: 'accident', target: 'b0' })
  const command = w.chronicle.at(-1)!
  const old = event('intervention', '旧版の手動命令')
  const events = [
    old,
    ...w.chronicle,
    event('war', '開戦'),
    ...Array.from({ length: 2400 }, (_, i) =>
      event('launch', '輸送船が出航', i * 30),
    ),
  ]
  const recent = liveTail(events)
  expect(recent.length).toBeLessThanOrEqual(532)
  expect(
    liveTail([...liveTail(events.slice(0, 1350)), ...events.slice(1350)]),
  ).toEqual(recent)
  const html = renderToStaticMarkup(
    <RecentChronicle entries={recent} kind="intervention" jump={noop} />,
  )
  expect(html).toContain(eventText(command.text))
  expect(html).toContain(old.text)
  expect(html).not.toContain('輸送船が出航')
  expect(recent.some((e) => e.kind === 'war')).toBe(true)
})

it('groups routine traffic by year, preserves the original reason, and formats population totals', () => {
  const tax = event(
    'diplomacy',
    '食料の輸入急増と国内減産を受け、緊急関税を発動（5%）',
  )
  const records = [
    tax,
    event('diplomacy', '緊急関税が期間満了'),
    tax,
    event('launch', '船が回航'),
    event('launch', '船が回航'),
    event('migration', '13人が移住'),
    event('migration', '14人が移住'),
    event('migration', '10人が移住', 366),
  ]
  const groups = timeline(records, '', true)
  expect(groups.length).toEqual(5)
  expect(groups.flatMap((b) => b.entries)).toHaveLength(records.length)
  expect(summary(groups[1])).toContain('計27人')
  expect(summary(groups[3])).toContain(tax.text)
  expect(eventText('収容力 +11,553,090人')).toBe('収容力 +1,155.31万人')
  const w = createWorld(224)
  w.chronicle = records
  const html = renderToStaticMarkup(<Chronicle w={w} jump={noop} />)
  // Eight entries need no filters.
  expect(html).not.toContain('年ごとに集約')
  w.chronicle = [...records, ...records]
  const longer = renderToStaticMarkup(<Chronicle w={w} jump={noop} />)
  expect(longer).toContain('年ごとに集約')
  expect(longer).toContain('1件ずつ')
  expect(html).toContain('国内減産')
  expect(html).toContain('計27人')
})

it('places accessible markers in the selected period and retains every clustered record, including manual commands', () => {
  const w = createWorld(228)
  w.day = START_DAY + 1000
  const war = event('war', '軍事衝突', 801)
  const manual = event('intervention', '命令', 802)
  const warning = event('crisis', '経済警戒', 990)
  w.chronicle = [
    event('peace', '停戦'),
    { ...war, actors: ['f1'] },
    war,
    manual,
    event('crisis', '遭難', 850),
    warning,
  ]
  const points = graphEvents(w, 1, 'f0')
  expect(points.map((p) => p.e)).toEqual([war, manual, warning])
  const marks = clusters(points, START_DAY + 800, w.day, 600)
  expect(marks).toHaveLength(2)
  expect(marks[0]).toMatchObject({
    x: 6,
    topic: 'intervention',
    entries: [war, manual],
  })
  expect(marks[1].topic).toBe('economic')
  const html = renderToStaticMarkup(
    <GraphEvents enabled w={w} years={1} jump={noop}>
      推移
    </GraphEvents>,
  )
  expect(html).toContain('破線は介入日')
  expect(html).toContain('戦争')
  expect(html).toContain('経済')
})
