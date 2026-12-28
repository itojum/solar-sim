// node scripts/fleet-audit.mjs saves/seed168-180.json.gz 1826
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'

export async function engine(entry = 'scripts/fleet-entry.ts') {
  const { output } = await build({
    configFile: false,
    logLevel: 'error',
    build: { ssr: entry, write: false },
  })
  return import(
    'data:text/javascript;base64,' +
      Buffer.from(output[0].code).toString('base64')
  )
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const days = Number(process.argv[3] ?? 360)
  if (!Number.isInteger(days) || days <= 0) throw Error('正の整数日を指定')
  const { audit } = await engine()
  const save = JSON.parse(gunzipSync(readFileSync(process.argv[2])))
  console.log(JSON.stringify(audit(save, days), null, 2))
}
