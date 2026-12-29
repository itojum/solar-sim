import { engine } from './fleet-audit.mjs'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
const { audit } = await engine('scripts/salvage-entry.ts')
for (const file of process.argv.slice(2))
  console.log(file, audit(JSON.parse(gunzipSync(readFileSync(file)))))
