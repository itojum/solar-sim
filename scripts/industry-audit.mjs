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
        const inject = (key, extra) => {
          if (!code.includes(key))
            throw Error('調査箇所を確認してください ' + key)
          return code.replace(key, extra + key)
        }
        if (id.endsWith('/sim/ore.ts') && intervention === 'shared') {
          const key = 'const sectors = 8'
          if (!code.includes(key)) throw Error('鉱区を確認してください')
          return code.replace(key, 'const sectors = 1')
        }
        if (id.endsWith('/sim/accounts.ts'))
          return inject(
            'const d = receipt(w)',
            'if(item===1&&seller!==to.ownerId&&quantity>0)globalThis.metalSale(seller,quantity);',
          )
        if (id.endsWith('/sim/entry.ts'))
          return inject(
            'if (choice) return spinOff',
            'globalThis.entry(b,minimum,choice);',
          )
        if (id.endsWith('/sim/emigration.ts'))
          return inject(
            'const willing = Math.min(wishing, h.intake)',
            'globalThis.wish(b,h.b,wishing,h.intake,h.free,x.seats);',
          )
        if (id.endsWith('/sim/movementHistory.ts'))
          return inject(
            'const key = [',
            'globalThis.land(m.mode,result,port,people,m.from);',
          )
        if (id.endsWith('/sim/companyGrowth.ts'))
          return inject(
            'install(b, x, cost, extension, service)',
            'globalThis.branchBuild(b,name,cost);',
          )
        if (id.endsWith('/sim/capital.ts')) {
          code = inject(
            'a.depreciation += before - left',
            'globalThis.worn(b,key,before-left);',
          )
          return inject(
            'addEquipment(x, amount, increment, service)',
            'globalThis.investment(b,x,amount);',
          )
        }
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
