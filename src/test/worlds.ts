import { inject, vi } from 'vitest'
import { deserialize, serialize, shared } from '../../scripts/world-store.mjs'
import type { OpeningMode, World } from '../sim/types'
import { engine } from '../wasm/engine'

// 開始時の世界は、市場と企業の状態を落ち着かせる計算に1回2秒前後かかる。
// 多くの試験が同じシードの世界を作るため、シードごとに1回だけ作り、以後は複製を渡す。
// ワーカー内ではglobalThis、ワーカー間では一時フォルダ（scripts/world-store.mjs）で共有する。
// 生成そのものを確かめる試験は `vi.importActual` で元の関数を使う。
// 直列化したまま持ち、渡すたびに復元する。structuredCloneより約35%速い。
const cache = globalThis as { testWorlds?: Map<string, Uint8Array> }

declare module 'vitest' {
  export interface ProvidedContext {
    worldStore: string
  }
}

vi.mock('../sim/index', async (importOriginal) => {
  const sim = await importOriginal<typeof import('../sim/index')>()
  const worlds = (cache.testWorlds ??= new Map())
  const reuse = (
    kind: string,
    make: (seed: number, mode?: OpeningMode) => World,
  ) => {
    return (seed: number, mode: OpeningMode = false) => {
      const key =
        kind +
        seed +
        (mode === 'countries' ? '-countries' : mode ? '-random' : '')
      const create = () => make(seed, mode)
      // Wasmで作る世界は末尾の桁が異なりうるため、他のワーカーには渡さない。
      let bytes = worlds.get(key)
      if (!bytes) {
        bytes = engine
          ? serialize(create())
          : shared(inject('worldStore'), key, create)
        worlds.set(key, bytes)
      }
      return deserialize(bytes) as World
    }
  }
  return {
    ...sim,
    createWorld: reuse('warm', sim.createWorld),
    coldWorld: reuse('cold', sim.coldWorld),
  }
})
