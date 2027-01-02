// These probes run only in a diagnostic TS bundle. Each pair encloses a
// synchronous block with no early exits. Never charge regional work to its
// first warehouse, which may have a very different economic role.
const blocks = {
  accounts: [
    ['production', 'b', '    beginContracts(b)', '    active.push(b)'],
    ['production', 'sites', ['    const d = districts', '    const d = sites.length > 1 ? openDistrict(sites, w) : undefined'],
      ['    if (!districts) for (const b of sites) {', '    const region = d && !rehearsal ? regionalHiring(sites, market, w.day) : undefined'], true],
    ['employment', 'b', '      prepareJobs(b, owner, region)'],
    ['finance', 'b', '      supplementWages(w, b)', '      fundProcessing(b)'],
    ['production', 'sites', ['    if (d) {\n      if (!engine?.world) regionalLabor(market, sites)', '    if (d) {\n      regionalLabor(market, sites)'],
      ['    if (prepared) batches.push(prepared)', '    finishArea(sites, market, d)'], true],
    ['production', 'sites', '    if (d) distributeProduction(d)', '    reviewArea(sites, market, d)', true],
    ['firms', 'sites', '    if (d) reviewRegionalFirms(w, market, sites, pending)', '    employers.push(market)'],
    ['firms', 'b', '    reviewServices(b, true, fields)', '    remit(w, b)'],
  ],
  credit: [
    ['finance', 'b', '    workout(w, b)', '    if (borrowed) borrowForHomes(b, owner, borrowed)'],
    ['finance', 'site.b', '      const project = proposal(w, site.b, site.funded)', '      else site.done = true'],
  ],
}

export function siteProbes(source, file) {
  for (const [key, target, start, end = start, before] of blocks[file] ?? []) {
    // Older revisions still have the Wasm branches. Try their boundary first.
    const line = marker => [marker].flat().map(m => '\n' + m + '\n').find(m => source.includes(m)) ?? '\n' + [marker].flat()[0] + '\n'
    const first = line(start), last = line(end)
    const left = source.indexOf(first), right = source.indexOf(last)
    if (left < 0 || right < left || source.lastIndexOf(first) !== left || source.lastIndexOf(last) !== right)
      throw Error('拠点診断の境界を特定できません ' + file + ' ' + start)
    const stop = right + (before ? 0 : last.length - 1)
    source = source.slice(0, left) + '\nglobalThis.__benchClosing?.sites.begin(' + target + ', "' + key + '");' +
      source.slice(left, stop) + '\nglobalThis.__benchClosing?.sites.end();' + source.slice(stop)
  }
  return source
}

const fields = ['production', 'employment', 'finance', 'firms']
const dimensions = {
  tier: b => b.unmanned ? 'mine' : b.economyTier ?? 'unknown',
  population: b => b.unmanned ? 'mine' : b.population < 20000 ? 'under20k'
    : b.population < 100000 ? 'under100k' : 'over100k',
  kind: b => b.unmanned ? 'mine' : b.kind,
}
const empty = () => ({ months: 0, production: 0, employment: 0, finance: 0, firms: 0, total: 0 })

export function siteProfile(now) {
  const groups = { tier: {}, population: {}, kind: {} }
  const direct = new Map(), shared = new Map()
  const month = new Map()
  let start, active, phase, measured = 0
  function begin(target, key) {
    if (active) throw Error('拠点診断の区間が重複しています')
    const subject = Array.isArray(target) && target.length === 1 ? target[0] : target
    active = month.get(subject)
    if (!active) month.set(subject, active = empty())
    phase = key
    start = now()
  }
  function end() {
    const elapsed = now() - start
    active[phase] += elapsed
    active.total += elapsed
    measured += elapsed
    active = undefined
  }
  function add(row, data) {
    row.months++
    for (const k of fields) row[k] += data[k]
    row.total += data.total
  }
  // Snapshot after employment has assigned the current tier and before migration.
  function finish() {
    if (active) throw Error('拠点診断の区間が未終了です')
    for (const [subject, data] of month) {
      const region = Array.isArray(subject)
      const members = region ? subject : [subject]
      const id = region ? JSON.stringify(members.map(b => b.id)) : subject.id
      const records = region ? shared : direct
      if (!records.has(id)) records.set(id, { ...empty(), ids: members.map(b => b.id) })
      add(records.get(id), data)
      for (const [dimension, classify] of Object.entries(dimensions)) {
        const group = groups[dimension]
        const label = classify(members[0])
        const name = !region ? label : members.every(b => classify(b) === label) ? 'shared-' + label : 'mixed'
        add(group[name] ??= empty(), data)
      }
    }
    month.clear()
  }
  function result(total) {
    if (active || month.size || measured > total + 1e-6) throw Error('拠点診断の集計が不正です')
    return { groups, direct: [...direct.values()], shared: [...shared.values()], measured, other: total - measured }
  }
  return { begin, end, finish, result }
}

const titles = {
  mine: '無人鉱山', outpost: '前哨基地', colony: '植民地', city: '都市', station: 'ステーション',
  under20k: '2万人未満', under100k: '2万〜10万人未満', over100k: '10万人以上',
  mixed: '地域共有・混在', unknown: '未分類',
}
export function siteReport(x, side) {
  const { sites, count, metrics } = x.closings
  if (!sites || !count) return ''
  const total = metrics.total.sum
  const row = (label, d) => '| ' + [label, (d.months / count).toFixed(2),
    ...fields.map(k => (d[k] / count).toFixed(2)), (d.total / count).toFixed(2),
    (100 * d.total / total).toFixed(2) + '%', (100000 * d.total / x.wallUs).toFixed(2) + '%'].join(' | ') + ' |'
  const lines = ['### 拠点別の月次処理（' + side + '）', '',
    '1決算あたりの平均ミリ秒。件数は拠点数または地域数。対全体は該当区間を全廃できた場合の短縮上限。各分類は同じ処理の再集計。', '',
    '| 分類 | 件数 | 生産等 | 雇用 | 金融等 | 企業審査等 | 計 | 対決算 | 対全体 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|']
  for (const [dim, title] of [['tier','経済段階'], ['population','人口'], ['kind','種類']]) {
    for (const [key, d] of Object.entries(sites.groups[dim])) {
      const name = key.startsWith('shared-') ? '地域共有・' + titles[key.slice(7)] : titles[key]
      lines.push(row(title + ' / ' + name, d))
    }
  }
  lines.push('', '共通処理・計測対象外は決算の ' + (100 * sites.other / total).toFixed(1) + '%。', '')
  return lines.join('\n')
}
