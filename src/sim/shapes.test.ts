import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { layOutWorld } from './shapes'
import type { World } from './types'

function layouts(w: World) {
  const firms = new Set<string>(),
    machines = new Set<string>()
  for (const b of Object.values(w.bases)) {
    for (const x of Object.values(b.businesses ?? {}))
      firms.add(Object.keys(x).join())
    for (const x of Object.values(b.equipment ?? {}))
      machines.add(Object.keys(x).join())
  }
  return { firms: firms.size, machines: machines.size }
}

it('keeps one layout for all firms and machines through closings and a reload', () => {
  const w = createWorld(3)
  for (let day = 0; day < 720; day++) step(w)
  expect(layouts(w)).toEqual({ firms: 1, machines: 1 })

  const text = JSON.stringify(w)
  const copy = JSON.parse(text) as World
  expect(layouts(copy).firms).toBeGreaterThan(1)
  layOutWorld(copy)
  expect(layouts(copy)).toEqual({ firms: 1, machines: 1 })
  expect(JSON.stringify(copy) === text).toBe(true)
  for (let day = 0; day < 90; day++) {
    step(w)
    step(copy)
  }
  expect(JSON.stringify(copy) === JSON.stringify(w)).toBe(true)
})

it('keeps fields that only an older version knows', () => {
  const w = createWorld(3)
  const b = Object.values(w.bases)[0]
  const name = Object.keys(b.businesses!)[0]
  Object.assign(b.businesses![name], { legacy: 5 })
  layOutWorld(w)
  expect(b.businesses![name]).toHaveProperty('legacy', 5)
})
