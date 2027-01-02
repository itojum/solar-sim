import { initialCultureShares, type Culture } from '../data/cultures'

// Whole people. Zero rows are omitted from the saveable distribution.
export type CulturePopulation = Record<string, number>

function checkCount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new RangeError('Invalid population')
}

// Compute national quotas once. Cap city allocations by the remaining quota
// (important for very small populations), leaving the balance to the last city.
export function initialCulturePopulations(
  country: keyof typeof initialCultureShares,
  populations: readonly number[],
): CulturePopulation[] {
  const shares = Object.entries(initialCultureShares[country])
  if (shares.reduce((sum, [, share]) => sum + share, 0) !== 100) {
    throw new RangeError('Invalid culture shares')
  }
  for (const n of populations) checkCount(n)
  const total = populations.reduce((sum, n) => sum + n, 0)
  checkCount(total)

  function allocate(n: number, limit?: CulturePopulation) {
    let left = n
    const rows = shares.map(([id, share]) => {
      // Divide first to avoid losing integer precision in n * share.
      const rest = (n % 100) * share
      const quota = Math.floor(n / 100) * share + Math.floor(rest / 100)
      const cap = limit ? (limit[id] ?? 0) : n
      const count = Math.min(quota, cap)
      left -= count
      return { id, count, cap, remainder: rest % 100 }
    })
    rows.sort((a, b) => b.remainder - a.remainder || (a.id < b.id ? -1 : 1))
    while (left > 0) {
      for (const row of rows) {
        if (left && row.count < row.cap) {
          row.count++
          left--
        }
      }
    }
    return Object.fromEntries(
      rows.filter((r) => r.count).map((r) => [r.id, r.count]),
    )
  }

  const remaining = allocate(total)
  return populations.map((n, index) => {
    if (index === populations.length - 1) return remaining
    const city = allocate(n, remaining)
    for (const [id, count] of Object.entries(city)) {
      remaining[id] -= count
      if (!remaining[id]) delete remaining[id]
    }
    return city
  })
}

type Branch = { id: string; people: number; share: number; distance: number }
export type CultureProfile = {
  total: number
  direct: ReadonlyMap<string, number>
  branches: readonly Branch[]
}

// Rebuild after a lineage change or load. Ancestors are indexed once per tree.
export function createCultureTree(cultures: readonly Culture[]) {
  const nodes = new Map<string, Culture>()
  for (const node of cultures) {
    if (
      !node.id ||
      node.id === 'root' ||
      node.id === 'unrecorded' ||
      nodes.has(node.id)
    ) {
      throw new Error('Invalid or duplicate culture ID: ' + node.id)
    }
    if (!Number.isFinite(node.distance) || node.distance < 0) {
      throw new RangeError('Invalid culture distance: ' + node.id)
    }
    nodes.set(node.id, node)
  }
  const paths = new Map<string, Culture[]>()
  for (const { id } of cultures) {
    const path: Culture[] = []
    const seen = new Set<string>()
    let next = id
    while (next !== 'root') {
      const node = nodes.get(next)
      if (!node) throw new Error('Unknown culture parent: ' + next)
      if (seen.has(next)) throw new Error('Culture cycle: ' + next)
      seen.add(next)
      path.push(node)
      next = node.parent
    }
    paths.set(id, path)
  }

  function profile(sites: readonly CulturePopulation[]): CultureProfile {
    const direct = new Map<string, number>()
    let total = 0
    for (const site of sites) {
      for (const [id, count] of Object.entries(site)) {
        checkCount(count)
        if (!count) continue
        if (id !== 'unrecorded' && !paths.has(id))
          throw new Error('Unknown culture: ' + id)
        total += count
        direct.set(id, (direct.get(id) ?? 0) + count)
      }
    }
    checkCount(total)
    const descendants = new Map<string, number>()
    for (const [id, count] of direct) {
      // Legacy populations with no known origin have no inferred ancestors.
      if (id === 'unrecorded') continue
      for (const node of paths.get(id)!) {
        descendants.set(node.id, (descendants.get(node.id) ?? 0) + count)
      }
    }
    // A stable order makes both directions sum exactly the same sequence.
    const branches = [...descendants.keys()].sort().map((id) => {
      const people = descendants.get(id)!
      return {
        id,
        people,
        share: people / total,
        distance: nodes.get(id)!.distance,
      }
    })
    return { total, direct, branches }
  }

  // Each path starts with the culture itself and excludes the root.
  // A directly inhabited parent may already be among the groups.
  function nearestAncestor(ids: readonly string[], limit: number) {
    const distances = ids.map((id) => {
      const ancestors = new Set<string>()
      let distance = 0
      for (const node of paths.get(id) ?? []) {
        if (distance > limit) break
        ancestors.add(node.id)
        distance += node.distance
      }
      return ancestors
    })
    if (!distances.length) return
    for (const id of distances[0].keys()) {
      if (distances.every((path) => path.has(id))) return nodes.get(id)
    }
  }

  return { profile, nearestAncestor }
}

// Merge the two sparse sets of branches in O(K). Profiles must come from
// the same tree version. An empty nation has no defined cultural distance.
export function cultureDistance(
  a: CultureProfile,
  b: CultureProfile,
): number | undefined {
  if (
    !a.total ||
    !b.total ||
    a.direct.has('unrecorded') ||
    b.direct.has('unrecorded')
  )
    return undefined
  let i = 0
  let j = 0
  let sum = 0
  while (i < a.branches.length || j < b.branches.length) {
    const left = a.branches[i]
    const right = b.branches[j]
    if (!right || (left && left.id < right.id)) {
      sum += left.distance * left.share
      i++
    } else if (!left || right.id < left.id) {
      sum += right.distance * right.share
      j++
    } else {
      sum += left.distance * Math.abs(left.share - right.share)
      i++
      j++
    }
  }
  return Math.min(100, sum)
}
