import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { act, check, limit, open, options, scenario } from '../test/scenarios'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { step } from './index'

// 途中で保存した場合の一致は propertiesResume.test.ts に分け、並列に実行する。
it(
  'keeps population, stocks, labour and debt valid under any interventions',
  async () => {
    await fc.assert(
      fc.property(scenario, (s) => {
        const w = open(s)
        for (const a of s.actions) {
          act(w, a)
          check(w)
        }
      }),
      options(40),
    )
  },
  limit,
)

it(
  'checks the Wasm closing after randomized interventions',
  () => {
    const zig = testEngine()
    // Start from the shared TS fixture; always cross at least one closing.
    fc.assert(
      fc.property(scenario, (s) => {
        const w = open(s)
        const before = zig.production.runs
        setEngine(zig)
        try {
          for (const a of s.actions) act(w, a)
          for (let day = 0; day < 30; day++) step(w)
          expect(zig.production.runs).toBeGreaterThan(before)
          check(w)
        } finally {
          setEngine(undefined)
        }
      }),
      options(6),
    )
  },
  limit,
)
