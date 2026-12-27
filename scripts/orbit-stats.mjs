// Take a snapshot only at Bench sample dates. Counters also include retired
// platforms so projects built and closed between two samples remain visible.
export function orbitStats(w) {
  const s = {
    built: 0,
    inhabited: 0,
    people: 0,
    peakSum: 0,
    expanded: 0,
    declined: 0,
    retired: 0,
    evacuated: 0,
    gridFuel: 0,
    freightFuel: 0,
    linerFuel: 0,
    hullMetal: 0,
    liftFuel: 0,
    trials: 0,
    labFeesCr: 0,
    salesCr: 0,
    outlayCr: 0,
    arrearsCr: 0,
  }
  const cr = w.usdPerCr ?? 1
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    const a = d.colony
    if (!a) continue
    const link = w.bases[d.builderId]?.orbitalLink
    s.built++
    s.inhabited += Number(!!d.habitat?.people)
    s.people += d.habitat?.people ?? 0
    s.peakSum += a.peak
    s.expanded += Number(a.expansions > 0)
    s.declined += Number(a.contractions > 0)
    s.retired += Number(!!d.retired)
    s.evacuated += d.habitat?.evacuated ?? 0
    s.gridFuel += link?.gridFuel ?? 0
    s.freightFuel += link?.freightFuel ?? 0
    s.linerFuel += link?.linerFuel ?? 0
    s.hullMetal += link?.hullMetal ?? 0
    s.liftFuel += a.propellant
    s.trials += a.trials ?? 0
    s.labFeesCr += (a.labFees ?? 0) * cr
    s.salesCr += a.sales * cr
    s.outlayCr += a.outlay * cr
    s.arrearsCr += (d.habitat?.arrears ?? 0) * cr
  }
  return s
}
