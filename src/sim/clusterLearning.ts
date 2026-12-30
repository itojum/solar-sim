import { factoryFor, factoryLayout, firstFactory } from './factories'
import { installed } from './industry'
import type { Base } from './types'

// Each factory has a unique item. Send only installed equipment, including
// idle lines whose supplier networks decay. Recipes and output are already
// in the production buffers. Keep this stride in sync with clusterLearning.zig.
export const learningSiteWords = 2 + 3 * (40 - firstFactory)

export function prepareLearning(
  sites: Base[],
  normal: ArrayLike<number>,
  data: Float64Array,
) {
  for (let s = 0; s < sites.length; s++) {
    const b = sites[s]
    const offset = s * learningSiteWords
    data[offset] = 0
    data[offset + 1] = installed(b)
    if (!b.plant || !b.equipment) continue
    const { names, items } = factoryLayout(b)
    let at = offset + 2
    for (let k = 0; k < names.length; k++) {
      const item = items[k]
      if (item < firstFactory) continue
      const gear = b.equipment[names[k]]
      if (!gear) continue
      data[at++] = item
      data[at++] = normal[item]
      data[at++] = gear.cluster ?? 0
    }
    data[offset] = (at - offset - 2) / 3
  }
}

export function applyLearning(sites: Base[], data: Float64Array) {
  for (let s = 0; s < sites.length; s++) {
    const offset = s * learningSiteWords
    const gear = sites[s].equipment!
    const end = offset + 2 + 3 * data[offset]
    for (let at = offset + 2; at < end; at += 3)
      gear[factoryFor(data[at])!].cluster = data[at + 2]
  }
}
