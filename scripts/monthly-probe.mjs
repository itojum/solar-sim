// Only in the 50-year Bench builds. Keep the same hooks on both sides.
// Fail closed when an edit moves a boundary.
export function monthlyProbe(detail = false) {
  return {
    name: 'monthly-probe',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('/src/sim/') || !id.endsWith('.ts')) return
      const insert = (anchor, before, after = '') => {
        if (code.split(anchor).length !== 2) throw Error(id + ': ' + anchor)
        code = code.replace(anchor, before + anchor + after)
      }
      if (id.endsWith('/sim/index.ts')) {
        const prefix = code.slice(0, code.indexOf('function closeMonth('))
        code = code.slice(prefix.length)
        insert('function closeMonth(w: World, cycle: number) {', '',
          '\n  const started = process.cpuUsage()')
        insert('  generations(w)\n}', '', '')
        code = code.replace('  generations(w)\n}', `  generations(w)
  const cpu = process.cpuUsage(started)
  globalThis.monthly?.push(cpu.user + cpu.system)
}`)
        if (detail) {
          const phases = [
            ['productionMonth(w, cycle, false, openProductionMonth(w))', 'production'],
            ['postMonthlySales(w, () => {', 'commerce'],
            ['closeAccounts(w)', 'accounts'],
            ['auditBudgets(w)', 'budget'],
            ['creditMonth(w)', 'credit'],
            ['closeIncomeAccounts(w)', 'firmsAndIncome'],
            ['closeDemography(residents, w.autonomyStudy)', 'population'],
            ['generations(w)', 'policy'],
          ]
          insert('const started = process.cpuUsage()', '', '\n  globalThis.phase()')
          for (const [call, name] of phases) {
            if (name === 'commerce') insert(call, "globalThis.phase('institutions')\n  ")
            else insert(call, '', "\n  globalThis.phase('" + name + "')")
          }
          insert('    closeAccounts(w)', "    globalThis.phase('commerce')\n")
        }
        code = prefix + code
      } else if (!detail) return
      else if (id.endsWith('/sim/planning.ts')) {
        insert('  if (opening) return (trend[i] = baseline)', '',
          '\n  globalThis.count(i < 5 ? "dailyMeter" : "processed")')
        if (code.includes('trend[i] = ready ?'))
          insert('  trend[i] = ready ?', '  globalThis.count(ready ? "ready" : "fallback")\n')
      } else if (id.endsWith('/sim/accounts.ts')) {
        insert('    const prepared = manufacture(', '    globalThis.count("areas")\n')
        insert('    const automation = localTech(b, owner).automation', '    globalThis.count("jobs")\n')
      } else if (id.endsWith('/sim/business.ts')) {
        insert('  const gap = Math.min(due, Math.max(0, -cash))', '',
          '\n  globalThis.count("settlements"); if (due) globalThis.count(gap ? "short" : "covered")')
      } else if (id.endsWith('/sim/labor.ts')) {
        insert('    if (n && academic(name) && b.academy) {', '',
          '\n      globalThis.count("academyContracts")')
        insert('    const n = prior - x.departures', '    globalThis.count("renewed")\n')
      } else if (id.endsWith('/sim/costing.ts')) {
        insert('  if (!shop?.payroll) return 0', '',
          '\n  globalThis.count("variance")')
        insert('  const rate = payrollRate(b, name, shop) ?? 0', '  globalThis.count("allocation")\n')
      } else return
      return code
    },
  }
}

export function distribution(values) {
  const v = [...values].sort((a, b) => a - b)
  const n = v.length
  if (!n) throw Error('no monthly samples')
  return {
    n,
    meanMs: v.reduce((a, b) => a + b, 0) / n / 1000,
    medianMs: (v[Math.floor((n - 1) / 2)] + v[Math.floor(n / 2)]) / 2000,
    p95Ms: v[Math.ceil(n * 0.95) - 1] / 1000,
    maxMs: v[n - 1] / 1000,
  }
}
