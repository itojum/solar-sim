const fiveYears = 5 * 365.2425

// A transfer ends a legal entity. It does not prove that the successor
// kept all of its branches in operation for the remainder of five years.
export function companyOutcomes(world, start) {
  const sites = new Set()
  const counts = {
    founded: 0, divisions: 0, active: 0, merged: 0, liquidated: 0,
    eligible: 0, survived: 0, mergedByFive: 0, liquidatedByFive: 0,
  }
  for (const f of Object.values(world.companies ?? {})) {
    if (!(f.founded > start)) continue
    counts.founded++
    sites.add(JSON.stringify([f.home, f.specialty]))
    if (f.parentCompany) counts.divisions++
    if (!f.closed) counts.active++
    else if (f.successor) counts.merged++
    else counts.liquidated++
    if (world.day - f.founded < fiveYears) continue
    counts.eligible++
    if (!f.closed || f.closed - f.founded > fiveYears) counts.survived++
    else if (f.successor) counts.mergedByFive++
    else counts.liquidatedByFive++
  }
  return { ...counts, uniqueEntries: sites.size }
}

// Concentration is measured separately within shared workplaces and across
// private companies. Never combine unrelated local cooperatives into one firm.
export function employmentStats(w, watch, staffAt = shop => shop?.workers) {
  const start = w.day
  const a = {
    periods: 0,
    retained: 0,
    ranked: 0,
    force: 0,
    unemployed: 0,
    observed: 0,
    hhi: 0,
    top: 0,
    leaderChanges: 0,
    comparisons: 0,
    longestLead: 0,
    privateJobs: 0,
    shared: 0,
    sharedHhi: 0,
    sharedTop: 0,
    dominant: 0,
    multi: 0,
    multiHhi: 0,
    multiTop: 0,
    multiDominant: 0,
    longestDominance: 0,
    additions: watch ? 0 : null,
    contested: watch ? 0 : null,
    entrantWins: watch ? 0 : null,
    entrantExpected: watch ? 0 : null,
  }
  let prior,
    streak = 0
  const history = new Array(240)
  const dominance = new WeakMap()
  watch?.(w, (lots, added) => {
    let count = 0,
      capacity = 0,
      young = 0,
      hires = 0,
      won = 0
    for (const [i, l] of lots.entries()) {
      const size = l.weight ?? l.units
      if (l.stopped || (l.employer?.delinquent ?? 0) >= 3 || !size) continue
      count++
      capacity += size
      hires += added[i]
      const birth = w.companies?.[l.owner]?.founded
      if (birth > start && w.day - birth < fiveYears) {
        young += size
        won += added[i]
      }
    }
    a.additions += hires
    if (count < 2 || !young || young === capacity) return
    a.contested += hires
    a.entrantWins += won
    a.entrantExpected += (hires * young) / capacity
  })
  return {
    observe() {
      a.periods++
      const payroll = new Map()
      for (const id in w.bases) {
        const b = w.bases[id]
        if (b.status === 'abandoned' || b.unmanned) continue
        a.force += b.labor?.force ?? 0
        a.unemployed += b.labor?.unemployed ?? 0
        for (const name in b.plots) {
          const p = b.plots[name]
          if (p.item < -1) continue
          const staff = staffAt(b.businesses?.[name]) ?? 0
          if (!staff) continue
          let jobs = 0,
            squares = 0,
            top = 0,
            firms = 0,
            owner
          const exact = p.lots.length > 1 && p.lots.every((l) => l.employer)
          for (const l of p.lots) {
            const n = exact ? (staffAt(l.employer) ?? 0) : (staff * l.units) / 10
            jobs += n
            squares += n * n
            if (n > top) {
              top = n
              owner = l.owner
            }
            if (!l.owner || !n) continue
            firms++
            payroll.set(l.owner, (payroll.get(l.owner) ?? 0) + n)
          }
          if (p.lots.length < 2 || !jobs || !exact) continue
          a.shared++
          a.sharedHhi += squares / (jobs * jobs)
          a.sharedTop += top / jobs
          if (top >= 0.8 * jobs) a.dominant++
          if (firms < 2) continue
          a.multi++
          a.multiHhi += squares / (jobs * jobs)
          a.multiTop += top / jobs
          if (top >= 0.8 * jobs) {
            a.multiDominant++
            const last = dominance.get(p)
            const n =
              last?.period === a.periods - 1 && last.owner === owner
                ? last.n + 1
                : 1
            dominance.set(p, { period: a.periods, owner, n })
            a.longestDominance = Math.max(a.longestDominance, n)
          }
        }
      }
      let total = 0,
        top = 0,
        squares = 0,
        leader
      for (const [id, n] of payroll) {
        total += n
        squares += n * n
        if (n > top || (n === top && id < leader)) {
          top = n
          leader = id
        }
      }
      // Compare endpoints 240 closes apart, including re-entry.
      const slot = a.periods % history.length
      const previous = history[slot]
      const current = payroll.size < 10 ? null : [...payroll]
        .sort(([i, x], [j, y]) => y - x || (i < j ? -1 : i > j ? 1 : 0))
        .slice(0, 5).map(([id]) => id)
      history[slot] = current
      if (current && previous) {
        a.ranked += previous.length
        for (const id of previous) if (current.includes(id)) a.retained++
      }
      if (total) {
        a.observed++
        a.hhi += squares / (total * total)
        a.top += top / total
        a.privateJobs += total
        if (prior) {
          a.comparisons++
          if (prior !== leader) a.leaderChanges++
        }
        streak = prior === leader ? streak + 1 : 1
        a.longestLead = Math.max(streak, a.longestLead)
      }
      prior = leader
    },
    snapshot() {
      return { ...a, ...companyOutcomes(w, start) }
    },
  }
}
