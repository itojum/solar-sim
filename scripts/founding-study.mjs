// 保存から進め、創業した企業の規模と世界順位、創業前に審査を待った年数を出す。
// 例  node scripts/founding-study.mjs saves/seed2026-200.json.gz 3600
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const [path, days = '3600'] = process.argv.slice(2)
if (!path || !Number.isSafeInteger(+days) || +days <= 0)
  throw Error('保存ファイルまたは新規世界のシード [日数]')
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  build: { ssr: 'scripts/founding-study.ts', write: false },
})
const { audit } = await import(
  'data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64')
)
const source = /^\d+$/.test(path) ? +path : JSON.parse(gunzipSync(readFileSync(path)))
console.log(JSON.stringify(audit(source, +days)))
