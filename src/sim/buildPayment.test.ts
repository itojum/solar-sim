import { expect, it } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { buyMaterial } from './building'
import { createWorld } from './index'
import { material } from './materialId'
import { supplySite } from './siteFixture'
import type { World } from './types'

it('settles successive claims against the same kit, bank, investors and warrant', () => {
  const original = createWorld(2026)
  function month(w: World) {
    const b = w.bases.b0,
      f = w.factions[b.ownerId]
    supplySite(b)
    b.kit = 12
    b.factoryProjects = [
      {
        name: '医薬品工場',
        months: 10,
        progress: 0,
        cost: { water: 1, food: 0, metal: 1, energy: 1, fuel: 1 },
      },
    ]
    const fills = [
      buyMaterial(w, b, f, { district: true }, 10),
      buyMaterial(w, b, f, { homes: true }, 100),
      buyMaterial(w, b, f, { factory: '医薬品工場' }, 1e9),
      buyMaterial(w, b, f, { utility: '発電所' }, 12),
    ]
    b.plant!.stock[material] = 1
    fills.push(buyMaterial(w, b, f, { district: true }, 5))
    return JSON.stringify([fills, b, w.factions])
  }
  const reference = month(structuredClone(original))
  const zig = testEngine()
  setEngine(zig)
  try {
    expect(month(original)).toBe(reference)
    expect(zig.world!.counts[253]).toBe(5)
  } finally {
    setEngine(undefined)
  }
})
