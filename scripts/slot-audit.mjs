// Offline observation only. Each run starts from the same snapshot, before
// the first booking, with or without the opportunity to make new offers.
import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
const [path, length = '360', mode = 'on'] = process.argv.slice(2)
if (
  !path ||
  !Number.isSafeInteger(+length) ||
  +length < 1 ||
  !['on', 'off'].includes(mode)
)
  throw Error('保存ファイル 日数 [on|off]')
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'slot-observer',
      enforce: 'pre',
      transform(code, id) {
        const inject = (key, add) => {
          if (!code.includes(key))
            throw Error('集計箇所を確認してください ' + key)
          return code.replace(key, add + key)
        }
        if (mode === 'off' && id.endsWith('/sim/freightSlots.ts'))
          return inject('const h = s.freighter', 'return;')
        if (id.endsWith('/sim/shipyard.ts'))
          return inject('o.hull.built = w.day', 'globalThis.completed();')
        if (id.endsWith('/sim/accounts.ts'))
          return inject(
            'const d = receipt(w)',
            'if(from.bodyId!==to.bodyId)globalThis.income(value-cost,item,quantity);',
          )
      },
    },
  ],
  build: { ssr: 'scripts/slot-entry.ts', write: false },
})
const { audit } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(output[0].code).toString('base64')
)
const save = JSON.parse(gunzipSync(readFileSync(path)))
console.log(JSON.stringify(audit(save, +length), null, 2))
