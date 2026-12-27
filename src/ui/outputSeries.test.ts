import { expect, it } from 'vitest'
import { createWorld, step, START_DAY } from '../sim'
import { annualSeries } from '../worker/annual'
import { recordClosing } from '../worker/series'
import type { Sample } from '../worker/types'
import { outputSeries } from './outputSeries'

it('attributes production to the owner at closing, even when a base changes hands', () => {
  const samples: Sample[] = [
    {
      day: START_DAY + 60,
      closing: true,
      data: {},
      output: [
        ['a', 'f0', 'earth', [1, 7]],
        ['a', 'f1', 'earth', [2, 5]],
        ['b', 'f1', 'moon', [0, 2]],
      ],
    },
    {
      day: START_DAY + 390,
      closing: true,
      data: {},
      output: [['b', 'f1', 'moon', [0, 0]]],
    },
  ]
  const rows = annualSeries(samples, START_DAY + 390)
  expect(outputSeries(rows, 1, '世界全体', ['world'])).toEqual([[14, 0]])
  expect(outputSeries(rows, 1, '国別', ['f0', 'f1'])).toEqual([
    [7, null],
    [7, 0],
  ])
  expect(outputSeries(rows, 1, '天体別', ['earth', 'moon'])).toEqual([
    [12, null],
    [2, 0],
  ])
  expect(outputSeries(rows, 1, '拠点別', ['a', 'b'])).toEqual([
    [12, null],
    [2, 0],
  ])
  expect(outputSeries(rows, 0, '世界全体', ['world'])).toEqual([[3, 0]])
  expect(annualSeries(rows, START_DAY + 390)).toEqual(rows)
  expect(samples[0].output![0][3]).toEqual([1, 7])
  delete samples[0].output
  const legacy = annualSeries(samples, START_DAY + 390)
  expect(outputSeries(legacy, 1, '世界全体', ['world'])).toEqual([[null, 0]])
})

it('persists the actual output of all products through save, reload and year compaction', () => {
  const world = createWorld(2026)
  for (let d = 0; d < 30; d++) step(world)
  const site = world.bases.b0
  const made = site.plant!.made.slice()
  const series = recordClosing(world, [], [])
  site.plant!.made.fill(0)
  const restored = JSON.parse(JSON.stringify(series)) as Sample[]
  world.day = world.accountsDay = START_DAY + 12 * 365 + 10
  const old = recordClosing(world, restored, [])[0]
  expect(old.annual).toBeDefined()
  expect(old.output?.find(([id]) => id === site.id)?.[3]).toEqual(made)
  expect(made.some((q) => q > 0)).toBe(true)
})

it('carries year-to-date amounts across commands and a reload without moving past output to a new owner', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  b.plant!.made[0] = 5
  w.day = w.accountsDay = START_DAY + 30
  const series = recordClosing(w, [], [])
  const old = b.ownerId
  const newOwner = Object.keys(w.factions).find((id) => id !== old)!
  series.push({ day: w.day + 1, closing: false, data: {} })
  const saved = JSON.parse(JSON.stringify(series)) as Sample[]
  w.day = w.accountsDay = START_DAY + 60
  b.ownerId = newOwner
  b.plant!.made[0] = 8
  const next = recordClosing(w, saved, [])
  expect(next[0].output).toBeUndefined()
  expect(
    next
      .at(-1)!
      .output!.filter((r) => r[0] === b.id)
      .map((r) => [r[1], r[3][0]]),
  ).toEqual([
    [old, 5],
    [newOwner, 8],
  ])
  expect(series[0].output!.find((r) => r[0] === b.id)![3][0]).toBe(5)
  delete series[0].output
  const legacy = recordClosing(w, series, [])
  expect(legacy.at(-1)!.output).toBeUndefined()
  w.day = w.accountsDay = START_DAY + 390
  expect(recordClosing(w, legacy, []).at(-1)!.output).toBeDefined()
})
