import { expect, it } from 'vitest'
import { createWorld, step } from './index'

// 200年分の検証は batch-<シード>.test.ts で並列に行う。
// 合計が同じでも独立や併合の時期は異なりうるため、決算ごとの国家数の推移を
// 比べる。推移が分かれた時点で違いは確定するので、そこで止める。
it('gives different seeds different political histories', () => {
  const worlds = [createWorld(0), createWorld(1)]
  const active = () =>
    worlds.map(
      (w) => Object.values(w.factions).filter((f) => !f.mergedInto).length,
    )
  let differs = false
  for (let day = 0; day < 73049 && !differs; day++) {
    for (const w of worlds) step(w)
    if (worlds[0].accountsDay !== worlds[0].day) continue
    const [a, b] = active()
    differs = a !== b
  }
  expect(differs).toBe(true)
}, 720000)
