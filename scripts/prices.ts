// Read-only snapshots and a paired, temporary cash shock. See docs/history/prices.md.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { START_DAY, YEAR } from '../src/sim/core'
import { worldCpi } from '../src/sim/cpi'
import { simulate } from '../src/sim/longRun'
import type { World } from '../src/sim/types'
import type { Save } from '../src/worker/types'
import { cash } from './cash'

function metrics(w: World) {
  const states = Object.values(w.factions).filter((f) => !f.mergedInto)
  const bases = Object.values(w.bases).filter((b) => b.status !== 'abandoned')
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
  const macro = (pick: (f: (typeof states)[number]) => number | undefined) =>
    sum(states.map((f) => pick(f) ?? 0))
  const nominal = macro((f) => f.accounts?.gdp)
  const real = macro((f) => f.accounts?.real)
  const money = sum(Object.values(cash(w)))
  const employees = sum(bases.map((b) => b.labor?.employed ?? 0))
  const wages = sum(bases.map((b) => b.labor?.payroll ?? 0))
  const firms = bases.flatMap((b) => Object.values(b.businesses ?? {}))
  const loans = states.flatMap((f) => f.bank?.book ?? [])
  const cr = w.usdPerCr ?? 1
  const pct = (n: number) => (100 * n) / nominal
  return {
    cashT: (money * cr) / 1e12,
    velocity: nominal / money,
    nominalT: (nominal * cr) / 1e12,
    realT: (real * cr) / 1e12,
    deflator: (100 * nominal) / real,
    cpi: worldCpi(w),
    wageCr: (wages * cr * YEAR) / 30 / employees,
    outputCr: (real * cr) / employees,
    debtPct: pct(macro((f) => f.budget?.debt)),
    ratePct: pct(macro((f) => (f.bank?.rate ?? 0) * (f.accounts?.gdp ?? 0))),
    investmentPct: pct((macro((f) => f.bank?.investment) * YEAR) / 90),
    arrearsPct:
      (100 * sum(firms.map((x) => x.arrears ?? 0))) /
      sum(firms.map((x) => x.payroll ?? 0)),
    loansPct: pct(macro((f) => f.bank?.loans)),
    firmsPct: pct(sum(loans.filter((l) => !l.home).map((l) => l.balance))),
    fundsPct: pct(macro((f) => f.budget?.finance?.cash)),
  }
}

const args = process.argv.slice(2)
const paired = args[0] === '--shock'
if (paired) args.shift()
if (!args.length) throw new Error('Specify at least one .json.gz save')
for (const path of args) {
  const data = gunzipSync(readFileSync(path)).toString()
  for (const shock of paired ? [0, 0.1] : [0]) {
    const save: Save = JSON.parse(data)
    const w = save.world
    // Scale household balances proportionally without changing any debts,
    // installations, wage offers or prices at the moment of the shock.
    const groups = Object.values(w.bases).flatMap(
      (b) => b.households?.groups ?? [],
    )
    const added = Object.values(cash(w)).reduce((a, b) => a + b, 0) * shock
    const deposits = groups.reduce((a, g) => a + Math.max(0, g.savings), 0)
    if (added && !deposits) throw new Error('No positive balances')
    if (added)
      for (const g of groups)
        g.savings += (added * Math.max(0, g.savings)) / deposits
    const log = () =>
      console.log(
        JSON.stringify({
          path,
          shock,
          year: Math.round((w.day - START_DAY) / YEAR),
          ...metrics(w),
        }),
      )
    log()
    if (paired)
      simulate(save, 3, 1, (row) => {
        if (row.type === 'period') log()
        if (row.type === 'problem') throw new Error(JSON.stringify(row))
      })
  }
}
