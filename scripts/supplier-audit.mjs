import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
const [path, days = '360', mode = 'risk', buyer = 'f7', seller = 'f5'] =
  process.argv.slice(2)
if (
  !path ||
  !Number.isSafeInteger(+days) ||
  +days <= 0 ||
  !['base', 'risk'].includes(mode)
)
  throw Error('保存ファイル 日数 base|risk [買い手 売り手]')
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  plugins:
    mode === 'base'
      ? [
          {
            name: 'baseline',
            enforce: 'pre',
            transform(_, id) {
              if (id.endsWith('/sim/sourceRisk.ts'))
                return 'export const sourceRisk=()=>()=>0'
            },
          },
        ]
      : [],
  build: { ssr: 'scripts/supplier-entry.ts', write: false },
})
const { audit } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(output[0].code).toString('base64')
)
console.log(
  JSON.stringify(
    audit(JSON.parse(gunzipSync(readFileSync(path))), +days, buyer, seller),
  ),
)
