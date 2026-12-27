import { build } from 'vite'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'

const { values } = parseArgs({
  options: {
    seed: { type: 'string', default: '2026' },
    years: { type: 'string', default: '10' },
    unrestricted: { type: 'boolean' },
    output: { type: 'string' },
  },
})
const seed = Number(values.seed),
  years = Number(values.years)
if (!Number.isSafeInteger(seed) || !Number.isSafeInteger(years) || years < 1)
  throw new Error('シードは整数、年数は正の整数で指定してください')
const out = await mkdtemp(join(process.cwd(), 'node_modules/.cargo-'))
try {
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      ssr: 'scripts/cargo-study.ts',
      outDir: out,
      rollupOptions: { output: { entryFileNames: 'study.mjs' } },
    },
  })
  const { createWorld, study } = await import(
    pathToFileURL(join(out, 'study.mjs')).href
  )
  const w = createWorld(seed)
  const audit = study(w, values.unrestricted)
  const start = process.cpuUsage()
  for (let i = 0; i < Math.floor((years * 365.2425) / 30) * 30; i++)
    audit.step()
  const { user, system } = process.cpuUsage(start)
  const { cohorts, ...report } = audit.report()
  const result = {
    seed,
    years,
    cpuSeconds: (user + system) / 1e6,
    hash: createHash('sha256').update(JSON.stringify(w)).digest('hex'),
    ...report,
  }
  if (values.output)
    await writeFile(
      values.output,
      JSON.stringify({ ...result, cohorts }) + '\n',
    )
  console.log(JSON.stringify(result, null, 2))
} finally {
  await rm(out, { recursive: true, force: true })
}
