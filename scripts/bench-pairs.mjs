import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { cpus, availableParallelism } from 'node:os'
import { schedule, conditions } from './bench-conditions.mjs'

function revision(dir) {
  return execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
}

export function environment(base, head, runner) {
  return {
    revisions: [revision(base), revision(head)], runner: revision(runner),
    node: process.version, v8: process.versions.v8, platform: process.platform,
    arch: process.arch, cpu: cpus()[0]?.model, cores: availableParallelism(),
    run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
  }
}

function sample(result, memory, worker, days) {
  const { cpuUs, progressUs, wallUs, verified, sent, replies, ready, missed, reused,
    hash, economy, peakRssKiB } = result
  if (![cpuUs, progressUs, wallUs].every(x => Number.isFinite(x) && x > 0) ||
      !hash || economy.length !== Math.floor((days + (result.offset ?? 0)) / 30))
    throw Error('試行データが不完全です')
  if (worker && (!verified || verified !== sent || !ready || !reused))
    throw Error('月次Workerの検証不足')
  return { ...(result.timeline && { timeline: result.timeline }), ...(result.single && { single: true }), ...(result.scans && { scans: result.scans, overlap: result.overlap, closings: result.closings }), cpuUs, progressUs, wallUs, peakRssKiB, memory, worker, verified, sent,
    replies, ready, missed, reused, hash, periods: economy.length,
    monthlyHash: createHash('sha256').update(JSON.stringify(economy)).digest('hex') }
}

// Reconstruct the actual execution order only after both processes have finished.
export function records(rows, settings, env) {
  const { rounds, mode, days, together, warmup, aa } = settings
  const memory = conditions(mode)
  if (aa && (env.revisions[0] !== env.revisions[1] || ['memory', 'parallel'].includes(mode)))
    throw Error('A/Aは同一SHA・同一方式で指定')
  const pairs = []
  for (let i = 0; i < rounds; i++) {
    const plan = schedule(rows, i)
    for (const [index, { row, sides }] of plan.entries()) {
      const [a, b] = row.pairs[i].map((v, side) =>
        sample(v, memory[side], !v.single && mode !== 'sync' && (mode !== 'parallel' || side === 1), days))
      pairs.push({ round: i + 1, position: index + 1, seed: row.seed,
        order: together ? 'concurrent' : sides[0] ? 'BA' : 'AB',
        warmupDays: together ? 0 : warmup, warmupSeed: together ? null : plan[0].row.seed,
        a, b, equal: a.hash === b.hash && a.monthlyHash === b.monthlyHash })
    }
  }
  return { schema: 1, env, settings, seeds: rows.map(r => r.seed), pairs }
}
