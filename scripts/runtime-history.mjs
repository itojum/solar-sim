// Run exactly the same bundled simulation in two Node executables.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'

const [, , otherNode, bundle] = process.argv
if (otherNode === '--sample') {
  const { createWorld, step } = await import(pathToFileURL(bundle).href)
  for (const seed of [0, 2026]) {
    const world = createWorld(seed)
    let day = 0
    for (const end of [0, 30, 366]) {
      for (; day < end; day++) step(world)
      const digest = createHash('sha256')
        .update(JSON.stringify(world))
        .digest('hex')
      console.log(seed, day, digest)
    }
  }
} else {
  if (!otherNode)
    throw new Error('比較するNode.jsの実行ファイルを指定してください')
  const { build } = await import('vite')
  const root = fileURLToPath(new URL('..', import.meta.url))
  const outDir = await mkdtemp(join(root, 'node_modules/.history-'))
  try {
    await build({
      root,
      configFile: false,
      logLevel: 'error',
      publicDir: false,
      build: {
        ssr: 'src/sim/index.ts',
        outDir,
        rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
      },
    })
    const sample = (node) => {
      const version = execFileSync(node, ['--version'], {
        encoding: 'utf8',
      }).trim()
      console.log(node, version)
      return execFileSync(
        node,
        [fileURLToPath(import.meta.url), '--sample', join(outDir, 'sim.mjs')],
        { encoding: 'utf8' },
      )
    }
    const reference = sample(otherNode)
    assert.equal(sample(process.execPath), reference)
    console.log(reference)
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}
