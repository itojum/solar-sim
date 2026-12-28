// Keep V8 tracing out of the timed processes. Reproduce the first seed in
// a fresh process so invalidations during warm-up remain visible too.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const replay = `
  const { createWorld, step } = await import(process.argv[1])
  for (const days of process.argv.slice(3).map(Number)) {
    const world = createWorld(Number(process.argv[2]))
    for (let i = 0; i < days; i++) step(world)
    console.log('END_REPLAY')
  }
`

export function deoptCounts(log) {
  const sections = log.split(/^END_REPLAY\r?$/m)
  if (sections.length !== 3) throw new Error('V8診断の区間が不明')
  return sections.slice(0, 2).map((part) => {
    const invalidated = part.match(/^\[marking dependent code .*$/gm) ?? []
    return [
      invalidated.length,
      invalidated.filter((line) => line.includes('dependent prototype chain changed')).length,
      (part.match(/^\[bailout /gm) ?? []).length,
    ]
  })
}

export function deoptReport(seed, bundles, warmup, days) {
  const counts = bundles.map((bundle) =>
    deoptCounts(execFileSync(process.execPath, [
      '--single-threaded', '--trace-deopt', '--input-type=module', '-e',
      replay, pathToFileURL(bundle).href, String(seed), String(warmup), String(days),
    ], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })),
  )
  const rows = ['予熱', '予熱後10年'].flatMap((period, i) =>
    ['無効化', 'うち prototype chain changed', '実行中の解除'].map(
      (label, j) => `| ${period} | ${label} | ${counts[0][i][j]} | ${counts[1][i][j]} |`,
    ),
  )
  return [
    `\n### V8の最適化解除（シード ${seed}、別プロセスで再実行）`,
    '', '| 区間 | 記録の種類 | 比較元 | 変更後 |', '|---|---|---:|---:|',
    ...rows, '', '記録件数はCPU時間に含めず、短縮率には換算しない。',
  ].join('\n')
}
