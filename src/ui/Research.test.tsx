import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, step } from '../sim'
import { researchSnapshot, researchTotals } from '../sim/researchHistory'
import { Research } from './Research'
import { ResearchHistory } from './ResearchHistory'
import { nodes, tracks } from '../data/technology'
import type { Save } from '../worker/types'
it('shows unique tech IDs and branch counts, selected research, costs and the applied state', () => {
  const w = createWorld(2026)
  // Brazil has the second design of environmental engineering.
  const f = w.factions.f3
  const before = structuredClone(f)
  expect(new Set(nodes.map((n) => n.id)).size).toBe(325)
  expect(new Set(nodes.map((n) => n.title)).size).toBe(325)
  const html = renderToStaticMarkup(
    <Research w={w} f={f} bases={[w.bases[f.capitalId]]} />,
  )
  for (const label of [
    ...tracks,
    '重点研究',
    '開始時の技術',
    '加圧ドーム',
    '設備導入率',
    '前提技術',
    '完了見込',
    '他国の支援',
    '必要研究力',
  ])
    expect(html).toContain(label)
  expect(html).not.toMatch(/undefined|NaN|Infinity/)
  expect(f).toEqual(before)
})
it('keeps historical research spending and staff under the original owner', () => {
  const world = createWorld(2026)
  const save: Save = { world, version: 4, series: [] }
  for (let i = 0; i < 60; i++) {
    step(world)
    if (world.accountsDay === world.day)
      save.series.push({
        day: world.day,
        data: {},
        research: researchSnapshot(world),
      })
  }
  const rows = save.series[0].research!
  const first = researchTotals(rows, 'nation', 'f1')
  expect(first[0]).toBeGreaterThan(0)
  expect(first[1]).toBeGreaterThan(0)
  world.bases.b1.ownerId = 'f0'
  expect(researchTotals(rows, 'nation', 'f1')).toEqual(first)
  expect(researchTotals(rows, 'body', 'earth')).toEqual(
    researchTotals(rows, 'world', ''),
  )
  for (const [scope, id] of [
    ['world', ''],
    ['body', 'earth'],
    ['nation', 'f1'],
    ['base', 'b1'],
  ]) {
    const html = renderToStaticMarkup(
      <ResearchHistory save={save} scope={scope} id={id} />,
    )
    expect(html).toContain('研究者数の推移')
    expect(html).not.toMatch(/undefined|NaN|Infinity/)
  }
})

import { populationComparison } from './NationalPopulation'
it('compares population rates using each historical owner and the pooled denominator', () => {
  const world = createWorld(2026)
  const save: Save = {
    version: 4,
    world,
    series: [
      {
        day: world.day + 360,
        closing: true,
        data: { f0: [400] },
        research: {
          a: ['f0', 'earth', 0, 0, 0, 0, 0, 0, 0, 0, [100, 10, 1, 2, 3, 0]],
          b: ['f0', 'mars', 0, 0, 0, 0, 0, 0, 0, 0, [300, 20, 5, 6, 0, 1]],
        },
      },
    ],
  }
  expect(
    Array.from(
      { length: 7 },
      (_, i) => populationComparison(save.series, i)[0].values.f0,
    ),
  ).toEqual([400, 15, 20, 7.5, 2.5, -5, 5])
  expect(
    renderToStaticMarkup(
      <ResearchHistory population save={save} scope="world" id="" />,
    ),
  ).toContain('国別比較')
})
