// One directional assessment per observer and counterpart at a 30-day closing.
// Callers share the previous closing's theatre totals. Only completed forces
// within 180 days on known routes count. Exclude aid tied to other wars.
export type TheatreExposure = {
  theatre: string
  inhabited: boolean
  interest: number
  opposing: number
  yearAgo?: number
  defence: number
  approvedAid: number
}

export type EssentialSupply = {
  good: string
  imports: number
  fromCounterpart: number
  demand90: number
  reserves: number
  alternative90: number
}

export type Pressure = {
  subordination?: boolean
  cession?: boolean
  leadsSanctions?: boolean
  // Highest share (0..1) in a shared union with a pending proposal by
  // this counterpart to reduce the observer's autonomy.
  autonomyProposalShare?: number
}

type Reason =
  | { kind: 'deployment'; theatre: string; points: number; growth: number }
  | { kind: 'supply'; good: string; points: number }
  | { kind: 'demand' | 'sanctions' | 'autonomy'; points: number }

export type ThreatAssessment = {
  score: number
  reasons: Reason[]
  militaryLead: boolean
  canSeekMediation: boolean
}

export function assessThreat(
  theatres: readonly TheatreExposure[],
  essentials: readonly EssentialSupply[],
  pressure: Pressure,
): ThreatAssessment {
  const reasons: Reason[] = []
  let deployment = 0
  for (const t of theatres) {
    if ((!t.inhabited && t.interest < 50) || t.opposing <= 0) continue
    const growth =
      t.yearAgo == null
        ? 0
        : t.yearAgo === 0
          ? 0.5
          : Math.max(0, Math.min(0.5, t.opposing / t.yearAgo - 1))
    const defence = t.defence + t.approvedAid * 0.5
    const points = 80 * (t.opposing / (t.opposing + defence)) + 40 * growth
    reasons.push({ kind: 'deployment', theatre: t.theatre, points, growth })
    deployment = Math.max(deployment, points)
  }
  let supply = 0
  for (const item of essentials) {
    if (item.imports <= 0 || item.demand90 <= 0) continue
    const gap = item.demand90 - item.reserves - item.alternative90
    if (gap <= 0 || item.fromCounterpart <= 0) continue
    const points =
      100 *
      Math.min(1, item.fromCounterpart / item.imports) *
      Math.min(1, gap / item.demand90)
    reasons.push({ kind: 'supply', good: item.good, points })
    supply = Math.max(supply, points)
  }
  let political = 0
  if (pressure.subordination || pressure.cession) {
    political += 50
    reasons.push({ kind: 'demand', points: 50 })
  }
  if (pressure.leadsSanctions) {
    political += 30
    reasons.push({ kind: 'sanctions', points: 30 })
  }
  if ((pressure.autonomyProposalShare ?? 0) >= 0.3) {
    political += 20
    reasons.push({ kind: 'autonomy', points: 20 })
  }
  const score = Math.max(deployment, supply, political)
  return {
    score,
    reasons,
    militaryLead: deployment > Math.max(supply, political),
    canSeekMediation: political > 0 && score >= 50,
  }
}

// A review prompts a budget/force check. It never issues an order.
export type DefenceReview = {
  high: number
  low: number
  reinforcing: boolean
}

export function nextDefenceReview(
  previous: DefenceReview | undefined,
  threat: ThreatAssessment,
): DefenceReview {
  const high =
    threat.militaryLead && threat.score >= 65
      ? Math.min(3, (previous?.high ?? 0) + 1)
      : 0
  const low = threat.score < 45 ? Math.min(12, (previous?.low ?? 0) + 1) : 0
  return {
    high,
    low,
    reinforcing: high === 3 || (low < 12 && !!previous?.reinforcing),
  }
}
