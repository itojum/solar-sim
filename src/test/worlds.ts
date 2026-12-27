import { vi } from 'vitest'
import type { World } from '../sim/types'

// 開始時の世界は、市場と企業の状態を落ち着かせる計算に1回150ミリ秒以上かかる。
// 多くの試験が同じシードの世界を作るため、シードごとに1回だけ作り、以後は複製を渡す。
// ワーカー内のどの試験ファイルからも再利用できるよう、globalThisに置く。
// 生成そのものを確かめる試験は `vi.importActual` で元の関数を使う。
const cache = globalThis as { testWorlds?: Map<string, World> }

vi.mock('../sim/index', async (importOriginal) => {
  const sim = await importOriginal<typeof import('../sim/index')>()
  const worlds = (cache.testWorlds ??= new Map())
  const reuse = (
    kind: string,
    make: (seed: number, randomNations?: boolean) => World,
  ) => {
    return (seed: number, randomNations = false) => {
      const key = kind + seed + (randomNations ? '-random' : '')
      if (!worlds.has(key)) worlds.set(key, make(seed, randomNations))
      return structuredClone(worlds.get(key)!)
    }
  }
  return {
    ...sim,
    createWorld: reuse('warm', sim.createWorld),
    coldWorld: reuse('cold', sim.coldWorld),
  }
})
