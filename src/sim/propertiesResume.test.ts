import * as fc from 'fast-check'
import { expect, it } from 'vitest'
import { act, limit, open, options, pick, scenario } from '../test/scenarios'
import type { World } from './types'

it(
  'continues identically after a save at any point',
  async () => {
    await fc.assert(
      fc.property(scenario, pick, (s, cut) => {
        const w = open(s)
        const split = cut % s.actions.length
        for (const a of s.actions.slice(0, split)) act(w, a)
        const saved: World = JSON.parse(JSON.stringify(w))
        for (const a of s.actions.slice(split)) {
          act(w, a)
          act(saved, a)
        }
        expect(JSON.parse(JSON.stringify(saved))).toEqual(
          JSON.parse(JSON.stringify(w)),
        )
      }),
      options(20),
    )
  },
  limit,
)
