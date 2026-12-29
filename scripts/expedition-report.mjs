import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function summarizePlans(plans) {
  const byStage = {}
  let checks = 0,
    cuts = 0,
    reviews = 0,
    finished = 0,
    landed = 0,
    nominal = 0,
    real = 0
  for (const plan of plans) {
    byStage[plan.stage] = (byStage[plan.stage] ?? 0) + 1
    checks += plan.checks
    cuts += plan.cuts
    if (plan.review) reviews++
    if (plan.stage !== 8) continue
    if (plan.finished) finished++
    if (plan.landed) landed++
    real += plan.real
    nominal += plan.nominal
  }
  return {
    plans: plans.length,
    byStage,
    reviews,
    checks,
    cuts,
    finished,
    landed,
    nominal,
    real,
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const path of process.argv.slice(2)) {
    const plans = readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    console.log(JSON.stringify({ path, ...summarizePlans(plans) }))
  }
}
