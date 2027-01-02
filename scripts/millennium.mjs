// No save writer. Keep existing checkpoints untouched and stream each report.
import { rm } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bundleSim } from './bundle.mjs'

const { out, bundle, code } = await bundleSim(
  fileURLToPath(new URL('..', import.meta.url)),
)
try {
  const { simulate } = await import(pathToFileURL(bundle).href)
  for (const seed of [168, 2026]) {
    const problems = simulate(seed, 1000, 10, (row) =>
      console.log(JSON.stringify({ code, ...row })),
    )
    if (problems) process.exitCode = 1
  }
} finally {
  await rm(out, { recursive: true, force: true })
}
