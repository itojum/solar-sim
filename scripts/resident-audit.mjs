import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { engine } from './fleet-audit.mjs'

const days = Number(process.argv[3] ?? 360)
if (!Number.isInteger(days) || days <= 0) throw Error('正の整数日を指定')
const { audit } = await engine('scripts/resident-entry.ts')
const save = JSON.parse(gunzipSync(readFileSync(process.argv[2])))
console.log(JSON.stringify(audit(save, days), null, 2))
