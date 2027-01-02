import { globSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// モックやグローバルの差し替えは、モジュールを共有する他の試験に漏れる。
// 該当するファイルは内容から判定し、1ファイルずつ分離して実行する。
const isolated = globSync('src/**/*.test.{ts,tsx}').filter((file) =>
  /\bvi\.(mock|doMock|stub|spyOn|useFakeTimers|resetModules)/.test(
    readFileSync(file, 'utf8'),
  ),
)

// 数年から数十年を1日ずつ進める重い試験。CIでは別のジョブで並列に実行する。
const history = [
  'colonization',
  'doctrine',
  'longRun',
  'properties',
  'propertiesResume',
  'replay',
  'sim',
  'support',
].map((name) => `src/sim/${name}.test.ts`)

export default defineConfig({
  plugins: [react()],
  test: {
    globalSetup: ['scripts/world-store.mjs'],
    setupFiles: ['src/test/worlds.ts'],
    // 40都市の世界を初期化・複製して進行する試験はCIで5秒を超えることがある。
    testTimeout: 15_000,
    // 既定はコア数−1。全コアを使う。
    maxWorkers: availableParallelism(),
    projects: [
      {
        extends: true,
        test: { name: 'isolated', include: isolated },
      },
      {
        extends: true,
        test: {
          name: 'history',
          include: history,
          exclude: isolated,
          isolate: false,
          // CIの実行環境は速さが2倍ほど変わる。既定の5秒では遅い回に時間切れになる。
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: [...isolated, ...history],
          // シミュレーション全体の読み込みをファイルごとに繰り返さない。
          isolate: false,
        },
      },
    ],
  },
})
