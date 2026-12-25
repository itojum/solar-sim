import { it, expect } from 'vitest'
import { createWorld } from '../sim'
import { appendSnapshot, cursor, incremental } from './live'
import type { Save } from './types'
it('joins only new events, replaces amended samples and resets thinned series', () => {
  const sample = (day: number) => ({ day, data: {} })
  const old: Save = {
    version: 1,
    world: createWorld(2026),
    series: [sample(10), sample(20), sample(30)],
  }
  const now = structuredClone(old)
  now.world.day++
  now.world.chronicle.push({ ...old.world.chronicle[0], day: now.world.day })
  now.series[2].population = { earth: 40 }
  now.series.push(sample(40))
  const incoming = incremental(now, cursor(old))
  expect(incoming.save.world.chronicle.length).toBe(1)
  expect(incoming.save.series.length).toBe(2)
  expect(appendSnapshot(old, incoming.save, incoming.keep)).toEqual(now)
  now.series.splice(1, 1)
  const year = incremental(now, cursor(old))
  expect(year.keep!.samples).toBe(0)
  expect(appendSnapshot(old, year.save, year.keep)).toEqual(now)
  expect(appendSnapshot(undefined, year.save, year.keep)).toBeUndefined()
})
it('sends averages once per closing and restores the cached report for live changes', () => {
  const old: Save = {
    version: 1,
    world: createWorld(2026),
    series: [],
    average: { count: 1, mean: { a: [20] } },
  }
  const now = structuredClone(old)
  now.world.day++
  const next = incremental(now, cursor(old))
  expect(next.save.average).toBeUndefined()
  expect(appendSnapshot(old, next.save, next.keep)?.average).toBe(old.average)
  now.world.accountsDay = now.world.day
  now.average = { count: 2, mean: { a: [40] } }
  const closed = incremental(now, cursor(old))
  expect(closed.save.average).toEqual(now.average)
})
