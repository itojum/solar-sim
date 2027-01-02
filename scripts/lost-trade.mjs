// 保存から進め、月の締めの後に残った不足を1件につき1つの理由に分ける。
// 例  node scripts/lost-trade.mjs saves/seed2026-200.json.gz 360
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const [path, days = '360'] = process.argv.slice(2)
if (!path || !Number.isSafeInteger(+days) || +days <= 0)
  throw Error('保存ファイル [日数]')
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  build: { ssr: 'scripts/lost-trade.ts', write: false },
})
const { audit } = await import(
  'data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64')
)
console.log(JSON.stringify(audit(JSON.parse(gunzipSync(readFileSync(path))), +days)))
