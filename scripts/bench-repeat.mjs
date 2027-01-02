import { scanCounts } from './bench-save.mjs'
// Aggregate already paired times. One workflow run remains one observation.
import { readFile } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { conditions, schedule } from './bench-conditions.mjs'
import { geometricMean, percent } from './bench-summary.mjs'

function median(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const n = sorted.length
  return (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2
}

function check(data) {
  const { schema, settings, env, seeds, pairs } = data
  const { days, years, mode, rounds, together, warmup, aa } = settings
  const long = years === 200 || years === 50
  if (schema !== 1 || !seeds.length || !env.node || !env.v8 || !env.platform || !env.arch ||
      !seeds.every(s => Number.isInteger(s) && s >= 0 && s <= 0xffffffff) ||
      ![aa, together, settings.allowChanges].every(x => typeof x === 'boolean') ||
      (together && (seeds.length !== 1 || rounds !== 1)) ||
      (years === 50 && (mode !== 'worker' || settings.allowChanges || settings.scans)) ||
      long !== together || new Set(seeds).size !== seeds.length ||
      !Number.isInteger(rounds) || rounds < 1 || pairs.length !== seeds.length * rounds ||
      !(years > 0) || days !== Math.round(years * 365.25) ||
      (settings.save ? !Number.isSafeInteger(warmup) || warmup < 0 : warmup !== Math.min(days, 1096)) || env.revisions.length !== 2 ||
      ![...env.revisions, env.runner].every(x => /^[0-9a-f]{40}$/.test(x)) ||
      (aa && (mode !== 'worker' || settings.allowChanges || env.revisions[0] !== env.revisions[1])))
    throw Error('比較条件または対数が不正')
  if (settings.save) {
    const { sha256, day, offset } = settings.save
    if (!/^[0-9a-f]{64}$/.test(sha256) || !Number.isFinite(day) ||
        !Number.isInteger(offset) || offset < 0 || offset >= 30 || seeds.length !== 1 || together)
      throw Error('セーブ条件が不正')
  }
  const memory = conditions(mode)
  for (let i = 0; i < rounds; i++) {
    const plan = schedule(seeds, i)
    for (const [j, { row, sides }] of plan.entries()) {
      const p = pairs[i * seeds.length + j]
      if (p.round !== i + 1 || p.position !== j + 1 || p.seed !== row ||
          p.order !== (together ? 'concurrent' : sides[0] ? 'BA' : 'AB') ||
          p.warmupSeed !== (together ? null : plan[0].row) ||
          p.warmupDays !== (together ? 0 : warmup)) throw Error('試行順・暖機の不一致')
      for (const [side, v] of [p.a, p.b].entries()) {
        const worker = !v.single && mode !== 'sync' && (mode !== 'parallel' || side === 1)
        if (settings.scans && !Object.keys(scanCounts()).every(k =>
          Number.isSafeInteger(v.scans?.[k]) && v.scans[k] >= 0))
          throw Error('候補走査件数が不正')
        if (v.memory !== memory[side] || v.worker !== worker ||
            (worker && (!(v.sent > 0) || v.verified !== v.sent || !(v.ready > 0) || !(v.reused > 0))) ||
            ![v.cpuUs, v.wallUs, v.progressUs].every(x => Number.isFinite(x) && x > 0) ||
            v.periods !== Math.floor((days + (settings.save?.offset ?? 0)) / 30) ||
            ![v.hash, v.monthlyHash].every(x => /^[0-9a-f]{64}$/.test(x)))
          throw Error('測定条件または記録が不正')
      }
      if (p.equal !== (p.a.hash === p.b.hash && p.a.monthlyHash === p.b.monthlyHash))
        throw Error('経済一致フラグの不整合')
    }
  }
}

export function summarize(list) {
  if (!list.length) throw Error('比較データなし')
  const [base] = list
  const seen = new Set()
  const lines = ['### 試行記録 ' + (base.settings.aa ? 'A/A（測定のばらつき）' : 'A/B'),
    '', '|実行|総CPU|経過|進行CPU|AB平均|BA平均|経済一致|',
    '|---|---:|---:|---:|---:|---:|---:|']
  const results = []
  let equal = true
  for (const job of list) {
    check(job)
    const { env, seeds, pairs, settings } = job
    if (!isDeepStrictEqual(base.settings, settings) || !isDeepStrictEqual(base.seeds, seeds) ||
        ['node','v8','platform','arch','runner','revisions'].some(k => !isDeepStrictEqual(base.env[k], env[k])))
      throw Error('異なる条件の集計はできません')
    if (list.length > 1 && (!env.run || seen.has(env.run))) throw Error('独立実行を識別できません')
    seen.add(env.run)
    const ratio = field => geometricMean(seeds.map(s => median(
      pairs.filter(p => p.seed === s).map(p => p.b[field] / p.a[field]))))
    const order = key => {
      const group = pairs.filter(p => p.order === key)
      return group.length ? percent(group.reduce((a, p) => a + p.b.cpuUs / p.a.cpuUs, 0) / group.length) : '—'
    }
    const matches = pairs.filter(p => p.equal).length
    equal &&= matches === pairs.length
    const cpu = ratio('cpuUs')
    results.push(cpu)
    lines.push('| ' + [env.run ?? 'local', percent(cpu), percent(ratio('wallUs')),
      percent(ratio('progressUs')), order('AB'), order('BA'), matches + '/' + pairs.length].join(' | ') + ' |')
  }
  const { years, aa, allowChanges } = base.settings
  const machines = new Set(list.map(({env}) => env.cpu + '/' + env.cores))
  lines.push('', '各実行はシード内の対比中央値を幾何平均。AB・BAは総CPUの対比の算術平均。')
  if (results.length > 1)
    lines.push('', '実行別の総CPU差の中央値 ' + percent(median(results)) +
      '、範囲 ' + percent(Math.min(...results)) + ' 〜 ' + percent(Math.max(...results)) + '。')
  if (machines.size > 1) lines.push('', '複数のCPU環境を含む。各対は同一ランナー内の比較。')
  const decision = base.settings.scans ? '走査診断は速度判定対象外。'
    : !equal || allowChanges ? '経済差または差の許容あり。速度判定対象外。'
    : aa ? '同一版の観測範囲。信頼区間や改善の判定には使用しない。'
    : base.settings.save ? '固定セーブの区間測定。'
    : years !== 10 ? '年代別の結果と合わせて確認する。'
    : results.every(r => r < 0.97) ? '短縮候補。独立実行の再現性と実経過を確認する。'
    : results.some(r => r > 1.03) ? '悪化の疑い。再測定する。'
    : '±3%以内または方向が不安定。短縮は未確認。'
  return lines.concat('', decision).join('\n')
}

// One concurrent pair per runner. Do not treat different seeds as repeats.
export function screen(jobs) {
  const first = jobs[0]
  const seen = new Set()
  const ratios = []
  for (const job of jobs) {
    check(job)
    const { settings, env, pairs: [pair] } = job
    if (settings.years !== 50 || !pair.equal || seen.has(pair.seed) ||
        !isDeepStrictEqual(first.settings, settings) ||
        ['node', 'v8', 'platform', 'arch', 'runner', 'revisions', 'run', 'attempt']
          .some(k => !isDeepStrictEqual(first.env[k], env[k])))
      throw Error('50年比較の条件、経済一致またはシードを確認してください')
    seen.add(pair.seed)
    ratios.push(pair.b.cpuUs / pair.a.cpuUs)
  }
  if (!ratios.length) throw Error('比較データなし')
  const mean = geometricMean(ratios)
  const faster = ratios.filter(r => r < 0.97).length
  const decision = first.settings.aa ? '同一版のため判定対象外'
    : ![2026, 0, 1, 3].every(s => seen.has(s)) || seen.size !== 4 ? '指定4シードが必要'
    : faster >= 3 && mean < 0.97 ? '200年の比較候補' : '予備条件に届かず'
  return '50年の総CPU比の幾何平均差 ' + percent(mean) + '、3%超の短縮 ' +
    faster + '/' + seen.size + '。' + decision + '。'
}

if (import.meta.main) {
  const preview = process.argv[2] === '--screen'
  const jobs = await Promise.all(process.argv.slice(preview ? 3 : 2).map(async f =>
    JSON.parse(await readFile(f, 'utf8'))))
  console.log(preview ? screen(jobs) : summarize(jobs))
}
