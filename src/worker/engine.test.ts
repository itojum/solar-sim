import { expect, it } from 'vitest'
import { createWorld, intervene, step } from '../sim'
import { createEngine } from './engine'

it('matches daily progression across a paused intervention and two closings', () => {
  const reference = createWorld(2026)
  const start = reference.day
  const closed: number[] = []
  const world = createWorld(2026)
  const engine = createEngine(world, () => closed.push(world.day))
  for (let i = 0; i < 29; i++) step(reference)
  engine.advance(29, [], {})
  intervene(reference, { kind: 'flare' })
  expect(engine.advance(0, [{ kind: 'flare' }, { kind: 'death' }], {}))
    .toMatchObject({ days: 0, day: reference.day, applied: [true, false] })
  const result = engine.advance(32, [], {}, () => true)
  expect(result).toMatchObject({ days: 1, reason: 'yield', day: start + 30 })
  engine.advance(31, [], {})
  for (let i = 0; i < 32; i++) step(reference)
  expect(closed).toEqual([start + 30, start + 60])
  expect(world.rngState).toBe(reference.rngState)
  expect(world).toEqual(reference)
})
