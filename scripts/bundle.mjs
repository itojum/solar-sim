import { createHash } from 'node:crypto'
import { mkdtemp, readFile } from 'node:fs/promises'
import { join } from 'node:path'

// 実行中にソースを編集しても影響しないよう、開始時の内容を1つにまとめる。
// 使い終わったら `out` を消す。
export async function bundleSim(root) {
  const { build } = await import('vite')
  const out = await mkdtemp(join(root, 'node_modules/.simulate-'))
  await build({
    root,
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      ssr: 'src/sim/longRun.ts',
      outDir: out,
      sourcemap: true,
      rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
    },
  })
  const bundle = join(out, 'sim.mjs')
  const code = createHash('sha256')
    .update(await readFile(bundle))
    .digest('hex')
    .slice(0, 12)
  return { out, bundle, code }
}
