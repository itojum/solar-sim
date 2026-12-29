import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { GroundTransfer } from './groundTransfers'

it('keeps a posting across a nested retry and a memory growth, then reuses the space', () => {
  const live = testEngine().world!
  const memory = live.utilities.memory
  // Empty finance sections stand in for another ledger using the same arena.
  const next = () => live.ledger(245, 3, d => d.fill(0))
  const plan = next()
  const start = plan.byteOffset
  plan[1] = 93
  live.holdGround(plan)
  const transfer = new GroundTransfer(plan.subarray(1), memory)
  expect(next().byteOffset).toBe(start + 24)
  expect(transfer.row[0]).toBe(93)
  memory.grow(1)
  expect(next().byteOffset).toBe(start + 24)
  expect(transfer.row[0]).toBe(93)
  live.releaseGround()
  expect(next().byteOffset).toBe(start)
})
