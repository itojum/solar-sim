import { globSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

// 200年を通して計算する試験。通常はシード2026の1本だけを実行する。
// `VITE_SIM_BATCH=1` で、ほかのシードを含む比較をファイルごとに並列で加える。
const batch = 'src/sim/batch-*.test.ts'
const long = ['src/sim/traffic.test.ts']
if (process.env.VITE_SIM_BATCH === '1') long.push(batch)

// モックやグローバルの差し替えは、モジュールを共有する他の試験に漏れる。
// 該当するファイルは内容から判定し、1ファイルずつ分離して実行する。
const isolated = globSync('src/**/*.test.{ts,tsx}').filter((file) =>
  /\bvi\.(mock|doMock|stub|spyOn|useFakeTimers|resetModules)/.test(
    readFileSync(file, 'utf8'),
  ),
)

// 長い試験を最初に始める。後に回すと、それだけが最後まで残る。
class LongestFirst extends BaseSequencer {
  async sort(files: TestSpecification[]) {
    const sorted = await super.sort(files)
    const rank = (file: TestSpecification) =>
      file.project.name === 'long' ? 0 : 1
    return sorted.sort((a, b) => rank(a) - rank(b))
  }
}

export default defineConfig({
  plugins: [react()],
  test: {
    setupFiles: ['src/test/worlds.ts'],
    // 既定はコア数−1。シードの比較で全枠を占めないよう、全コアを使う。
    maxWorkers: availableParallelism(),
    sequence: { sequencer: LongestFirst },
    projects: [
      {
        extends: true,
        test: { name: 'long', include: long, isolate: false },
      },
      {
        extends: true,
        test: { name: 'isolated', include: isolated },
      },
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: [...long, batch, ...isolated],
          // シミュレーション全体の読み込みをファイルごとに繰り返さない。
          isolate: false,
        },
      },
    ],
  },
})
