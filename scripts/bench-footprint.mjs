// Called outside the timed loop, once after the last statistical sample.
export function structure(world) {
  let workshops = 0,
    shares = 0,
    units = 0
  const bases = Object.values(world.bases)
  for (const b of bases) {
    for (const p of Object.values(b.plots ?? {})) {
      workshops++
      shares += p.lots.length
      for (const lot of p.lots) units += lot.units
    }
  }
  return {
    bases: bases.length,
    workshops: workshops || null,
    shares: workshops ? shares : null,
    units: workshops ? units : null,
    firms: world.companies
      ? Object.values(world.companies).filter((c) => !c.closed).length
      : null,
  }
}

export function footprintReport(seed, base, head) {
  const row = (name, data) => {
    const {
      peakClosingUs,
      peakRssKiB,
      worldBytes,
      bases,
      workshops,
      shares,
      units,
      firms,
    } = data
    const metrics = [
      (peakClosingUs / 1000).toFixed(2),
      peakRssKiB,
      worldBytes,
      bases,
      workshops,
      shares,
      units,
      firms,
    ]
    return '| ' + [name, ...metrics.map((x) => x ?? '—')].join(' | ') + ' |'
  }
  return [
    '#### 200年時点の負荷と規模（シード ' + seed + '）',
    '| 版 | 決算日最大CPU ms | 最大RSS KiB | World JSON B | 全拠点 | 区画台帳 | 持分行 | 口数 | 存続企業 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    row('比較元', base),
    row('変更後', head),
  ].join('\n')
}
