// Offline only. Direct moves are overwritten by the next payroll. Observe
// them at the matching site, without adding callbacks to the daily worker.
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const [path, days = '90', intervention = 'base'] = process.argv.slice(2)
if (!path || !(Number.isSafeInteger(+days) && +days > 0))
  throw Error('保存ファイル 日数 [試験名]')
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'record-transfers',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/sim/labor.ts')) return
        const key = 'switches += moved'
        if (!code.includes(key)) throw Error('転職の記録箇所を確認してください')
        if (intervention === 'noTraining')
          code = code.replace(
            'const l = b.labor,\n    a = b.academy',
            'return;const l = b.labor,\n    a = b.academy',
          )
        if (intervention === 'noSwitch')
          code = code.replace('kept ? matchOffers(bids) : 0', '0')
        return code.replace(key, 'globalThis.jobMove(x,to.shop,moved);' + key)
      },
    },
  ],
  build: { ssr: 'scripts/industry-entry.ts', write: false },
})
const { audit } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(output[0].code).toString('base64')
)
const save = JSON.parse(gunzipSync(readFileSync(path)))
console.log(JSON.stringify(audit(save, +days, intervention), null, 2))
