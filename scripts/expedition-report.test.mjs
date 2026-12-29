import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizePlans } from './expedition-report.mjs'

test('repeated procurement checks do not count as additional projects or spending', () => {
  const plan = {
    stage: 8,
    checks: 4,
    cuts: 1,
    review: true,
    finished: true,
    landed: false,
    nominal: 120,
    real: 100,
  }
  assert.deepEqual(
    summarizePlans([plan, { ...plan, stage: 7, review: false }]),
    {
      plans: 2,
      byStage: { 7: 1, 8: 1 },
      reviews: 1,
      checks: 8,
      cuts: 2,
      finished: 1,
      landed: 0,
      nominal: 120,
      real: 100,
    },
  )
})
