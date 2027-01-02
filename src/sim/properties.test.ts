import * as fc from 'fast-check'
import { it } from 'vitest'
import { act, check, limit, open, options, scenario } from '../test/scenarios'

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
