import { maxLevel } from '../data/technology'
import { techNames, techs } from '../sim/core'

export const techTotal = techs.reduce((sum, t) => sum + maxLevel(t), 0)
const groups = new Map<number, string[]>()
for (const t of techs) {
  const limit = maxLevel(t)
  groups.set(limit, [...(groups.get(limit) ?? []), techNames[t]])
}
export const techLimits = [...groups]
  .sort((a, b) => a[1].length - b[1].length)
  .map(
    ([limit, fields], i) =>
      (i && i === groups.size - 1 ? 'その他の分野' : fields.join('・')) +
      'は最大' +
      limit,
  )
  .join('、')
