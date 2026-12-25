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

export default defineConfig({
  plugins: [react()],
  test: {
    setupFiles: ['src/test/worlds.ts'],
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
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: isolated,
          // シミュレーション全体の読み込みをファイルごとに繰り返さない。
          isolate: false,
        },
      },
    ],
  },
})
