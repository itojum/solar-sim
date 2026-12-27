import type { Sample } from '../worker/types'

export type OutputScope = '世界全体' | '天体別' | '国別' | '拠点別'

// Only scan one product. Absent records are gaps, including pre-founding years.
export function outputSeries(
  rows: Sample[],
  item: number,
  scope: OutputScope,
  ids: string[],
) {
  const index = new Map(ids.map((id, i) => [id, i]))
  const values = ids.map(() => Array<number | null>(rows.length).fill(null))
  rows.forEach((row, i) => {
    for (const [base, owner, body, made] of row.output ?? []) {
      const id =
        scope === '国別'
          ? owner
          : scope === '天体別'
            ? body
            : scope === '拠点別'
              ? base
              : 'world'
      const j = index.get(id)
      if (j == null || made[item] == null) continue
      values[j][i] = (values[j][i] ?? 0) + made[item]
    }
  })
  return values
}
