// Keep the production close separate from the later daily snapshot.
export function markets(measure) {
  let opening
  const periods = []
  const seen = new WeakSet()
  let localLoans = 0,
    equipmentLoans = 0
  return {
    observe(w) {
      const cr = w.usdPerCr ?? 1
      opening ??= {
        gdp: w.bodyAccounts?.earth?.gdp * cr,
        real: w.bodyAccounts?.earth?.real * cr,
      }
      for (const f of Object.values(w.factions ?? {})) {
        for (const loan of f.bank?.book ?? []) {
          if (!(loan.operator || loan.branch) || seen.has(loan)) continue
          seen.add(loan)
          if (loan.operator) localLoans++
          if (loan.branch) equipmentLoans++
        }
      }
      if (measure) {
        periods.push(measure(w))
        if (periods.length > 12) periods.shift()
      }
    },
    snapshot(w) {
      const cr = w.usdPerCr ?? 1
      const firms = Object.values(w.companies ?? {}).filter((c) => !c.closed)
      const companies = []
      const turnover = {}
      let operators = 0,
        splitPay = 0
      let financed = 0,
        installed = 0,
        working = 0
      for (const c of firms) {
        for (const r of c.branches) {
          const p = w.bases[r.base]?.plots?.[r.name]
          const l = p?.lots.find((x) => x.owner === c.id)
          if (l?.employer && p.item >= 0) {
            operators++
            if (
              (l.employer.arrears ?? 0) > 0 &&
              p.lots.some((v) => v.employer && !v.employer.arrears)
            )
              splitPay++
          }
          if (l?.equipment?.value > 0) installed++
          if (r.finance) financed++
          working += r.working ?? 0
        }
        const lines = {}
        let sales = 0
        for (const flow of c.reports?.flows ?? []) {
          sales += flow[0] * cr
          for (const [name, v] of Object.entries(flow[4] ?? {})) {
            lines[name] = (lines[name] ?? 0) + v.sales * cr
            turnover[name] = (turnover[name] ?? 0) + v.sales * cr
          }
        }
        if (sales > 0) {
          const [line, amount] =
            Object.entries(lines).sort((a, b) => b[1] - a[1])[0] ?? []
          companies.push({
            name: c.identity?.name,
            specialty: c.specialty,
            sales,
            line,
            amount,
          })
        }
      }
      companies.sort((a, b) => b.sales - a.sales)
      const sectors = periods.at(-1)?.map(({ name }, i) => {
        const values = periods.map((row) => row[i])
        const real = values.reduce((v, x) => v + x.real, 0) / values.length
        const hours = values.reduce((v, x) => v + x.hours, 0) / values.length
        const perHour =
          hours && values.every((v) => !v.missing) ? real / hours : null
        return { name, real, hours, perHour }
      })
      const regions = Object.values(w.factions)
        .filter((f) => f.region && !f.mergedInto)
        .map((f) => [
          f.region,
          f.accounts?.residents,
          f.accounts?.real * cr,
          f.cycle?.collapses,
        ])
      return {
        opening,
        sectors,
        regions,
        installed,
        localLoans,
        equipmentLoans,
        operators,
        splitPay,
        turnover,
        financed,
        working: working * cr,
        first: companies[0],
        switched: companies.filter((c) => c.line && c.line !== c.specialty)
          .length,
      }
    },
  }
}
