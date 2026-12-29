import { build } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { resolve } from 'node:path'

const [path, days, mode] = process.argv.slice(2)
if (
  !['base', 'treasury', 'credit', 'parts', 'transport'].includes(mode) ||
  !(+days > 0 && Number.isInteger(+days))
)
  throw Error('save.json.gz days base|treasury|credit|parts|transport')
const root = '.'
function inject(code, before, after) {
  if (code.split(before).length !== 2) throw Error(before)
  return code.replace(before, after)
}
const { output } = await build({
  configFile: false,
  logLevel: 'error',
  plugins: [
    {
      name: 'expeditions',
      enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/sim/index.ts'))
          return (
            code +
            "\nexport {layOutWorld} from './shapes'\nexport {upgradeResearchSave} from './researchSave'"
          )
        if (id.endsWith('/sim/logistics.ts')) {
          code = inject(
            code,
            ': colonyYard(w, b, f))',
            ': globalThis.seeYard(colonyYard(w,b,f)))',
          )
          const add = (line, call) => {
            code = inject(code, line, line + ';' + call)
          }
          add(
            'if (proposal.score <= 0) break',
            'globalThis.plan(f.id,proposal.to,retry||reassess)',
          )
          add(
            'for (const origin of portsFor(w, f, ready, proposal.to, false)) {',
            'globalThis.track(1)',
          )
          add(
            'missions.push({ origin, route, value, purpose: proposal.purpose })',
            'globalThis.track(2)',
          )
          add(
            'const dest = mission.route.to',
            'globalThis.plan(f.id,dest,retry||reassess);globalThis.track(3)',
          )
          add(
            'if (!isMine && passengers < pioneerCrew) continue',
            'globalThis.track(4)',
          )
          code = inject(
            code,
            'let expedition = fundExpedition(',
            'globalThis.funding=true; let expedition = fundExpedition(',
          )
          code = inject(
            code,
            'if (!expedition) continue\n      const ship = launch(',
            'globalThis.funding=false; if (!expedition) continue\n      const ship = launch(',
          )
          add('passengers = Math.floor(passengers / 2)', 'globalThis.cut()')
          add('ship.purpose = purpose', 'globalThis.shipped(ship,origin)')
          add(
            'if (landingFailed(w, s, route)) return endMigration(w, s)',
            'globalThis.arrive(s)',
          )
          return code
        }
        if (id.endsWith('/sim/colonization.ts')) {
          code = inject(
            code,
            'const total = combine(cargo, cost)',
            'const total = combine(cargo, cost);if(globalThis.funding)globalThis.track(4.2)',
          )
          return inject(
            code,
            'if (\n      !commission(yard, cost.metal',
            'if(globalThis.funding)globalThis.track(4.5); if (\n      !commission(yard, cost.metal',
          )
        }
        if (id.endsWith('/sim/national.ts')) {
          code = inject(
            code,
            '// A yard in another town',
            'globalThis.track(5); // A yard in another town',
          )
          code = inject(
            code,
            'if (!f.budget || !quote || f.budget.reserves < quote.bill) return false',
            `if (quote) globalThis.track(6);
           if (${mode === 'treasury'} && globalThis.funding && quote && f.budget) f.budget.reserves=Math.max(f.budget.reserves,quote.bill)
           if (!f.budget || !quote || f.budget.reserves < quote.bill) return false
           globalThis.track(7,quote.bill,f)`,
          )
          return code
        }
        if (mode === 'transport' && id.endsWith('/sim/lines.ts'))
          return inject(code, 'quays *', '2 * quays *')
        if (mode === 'credit' && id.endsWith('/sim/credit.ts'))
          return inject(
            code,
            'let cap = bank.equity * 0.25',
            'let cap = bank.equity',
          )
      },
    },
  ],
  build: {
    ssr: resolve(root, 'src/sim/index.ts'),
    write: false,
    rollupOptions: { input: resolve(root, 'src/sim/index.ts') },
  },
})
if (output.length !== 1) throw Error('unexpected chunks')
const { step, layOutWorld, upgradeResearchSave } = await import(
  'data:text/javascript;base64,' +
    Buffer.from(output[0].code).toString('base64')
)
const { world: w, version } = JSON.parse(gunzipSync(readFileSync(path)))
layOutWorld(w)
upgradeResearchSave(w, version)
if (mode === 'parts')
  for (const b of Object.values(w.bases))
    if (b.bodyId === 'earth' && b.plant && b.status !== 'abandoned') {
      for (const [i, x] of [
        [34, 12],
        [35, 100],
        [36, 4],
        [24, 6],
        [33, 1000],
      ])
        b.plant.stock[i] += x
    }
const plans = new Map()
const ships = new Map()
let current
globalThis.seeYard = (booking) => {
  if (booking && current) globalThis.track(0.5)
  return booking
}
globalThis.plan = (id, to, review) => {
  const key = [w.day, id, to].join('/')
  if (!plans.has(key))
    plans.set(key, { key, review, stage: 0, cuts: 0, checks: 0 })
  current = plans.get(key)
}
globalThis.track = (stage, bill, f) => {
  if (!current || (stage >= 5 && !globalThis.funding)) return
  current.stage = Math.max(stage, current.stage)
  if (stage === 5) current.checks++
  if (stage === 7) {
    current.nominal = bill * w.usdPerCr
    current.real = (current.nominal * 100) / (f.accounts?.cpi ?? 100)
  }
}
globalThis.cut = () => current.cuts++
globalThis.shipped = (ship, b) => {
  current.stage = 8
  current.origin = b.bodyId
  current.ready = ship.readyDay
  ships.set(ship.id, current)
  current = undefined
}
globalThis.arrive = (s) => {
  if (ships.has(s.id)) ships.get(s.id).landed = true
}
for (let i = 0; i < +days; i++) {
  current = undefined
  step(w)
  for (const [id, p] of ships)
    if (w.day >= p.ready && (w.ships[id] || p.landed)) p.finished = true
}
for (const p of plans.values()) console.log(JSON.stringify(p))
