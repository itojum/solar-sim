import { it, expect } from 'vitest'
import { createWorld } from '../sim'
import { overview } from '../worker/overview'
import { observe, includesEvent, lenses } from './lenses'
import { renderToStaticMarkup } from 'react-dom/server'
import { Outliner } from './Outliner'
it('compares real output only with an available prior closing and surfaces food risks', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  b.stock.food = 0
  b.larder = { kept: 0, use: 10 }
  const frame = overview(w, [])
  expect(observe(w, frame, '経済').compare).toBe(false)
  const old = overview(w, [
    {
      day: w.accountsDay! - 360,
      closing: true,
      data: {},
      realGdp: { nation: { [f.id]: f.accounts!.real * 2 }, body: {}, base: {} },
    },
  ])
  const economy = observe(w, old, '経済')
  expect(economy.rows.find((r) => r.id === f.id)?.value).toBe('-50%')
  const crisis = observe(w, old, '危機')
  expect(crisis.alerts.find((r) => r.id === b.id)?.value).toContain('食料')
  expect(crisis.colors[b.bodyId]).toBe('#ff7773')
  for (const lens of lenses) {
    const data = observe(w, old, lens)
    if (lens !== '政治' && lens !== '危機') expect(data.colors).toEqual({})
    const html = renderToStaticMarkup(
      <Outliner
        w={w}
        data={data}
        lens={lens}
        body="earth"
        pins={['earth']}
        pin={() => {}}
        showBody={() => {}}
        inspect={() => {}}
      />,
    )
    expect(html).toContain('ピン留め')
    expect(html).not.toMatch(/NaN|Infinity|undefined/)
  }
})
it('keeps treaty, economic and conflict news in the relevant views', () => {
  const event = {
    kind: 'war' as const,
    text: '開戦',
    actors: [],
    day: 1,
    byPlayer: false,
  }
  expect(lenses.filter((l) => includesEvent(l, event))).toEqual([
    '政治',
    '危機',
  ])
  expect(
    includesEvent('経済', {
      ...event,
      kind: 'development',
      text: '農場に追加出資',
    }),
  ).toBe(true)
  expect(
    includesEvent('貿易・航路', {
      ...event,
      kind: 'diplomacy',
      text: '貿易協定を締結',
    }),
  ).toBe(true)
})
