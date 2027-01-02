import { reviewBelonging } from './belonging'
import { initialCultures, type Culture } from '../data/cultures'
import { baseIndex } from './baseIndex'
import { bodyNames, START_DAY, record } from './core'
import { createCultureTree, type CulturePopulation } from './cultures'
import {
  convert,
  leadingGroups,
  reviewParentCultures,
  type Candidate,
} from './parentCulture'
import type { Base, World } from './types'

export type DerivedCulture = Culture & {
  day: number
  origin: string
  reason: 'fusion' | 'branch' | 'regional'
  // Population at formation. Divide by the sum to recover the original shares.
  history?: [number, number][]
  sources: CulturePopulation
}
type Local = Candidate & { reason: 'fusion' | 'branch'; owner: string }
export type CulturalEvolution = {
  day: number
  local: Record<string, Local>
  nodes: DerivedCulture[]
}
const year = 360
const initialTree = createCultureTree(initialCultures)

function localCandidate(
  w: World,
  b: Base,
  previous: Local | undefined,
  tree: typeof initialTree,
  young: Set<string>,
): Local | undefined {
  const f = w.factions[b.ownerId]
  const { people, total } = b.cultures!
  const independent =
    !!f.parentId && f.capitalId === b.id && w.day - f.founded >= 50 * year
  const autonomy = b.institutions?.autonomy && b.identity >= 70
  const distinct = b.identity >= 80
  if (!independent && !autonomy && !distinct) return
  const old = previous?.owner === b.ownerId ? previous : undefined

  // Keep the target after formation while the original constituency plus
  // the new culture still represents at least 60% of local residents.
  if (
    old?.parent &&
    (old.reason === 'fusion' ? autonomy : distinct || independent)
  ) {
    const n = old.sources.reduce((sum, id) => sum + (people[id] ?? 0), 0)
    if (n && (n + (people[old.parent] ?? 0)) * 100 >= total * 60) return old
  }
  const counts = new Map(Object.entries(people))
  const groups = autonomy && leadingGroups(counts, total, young)
  // Ancestor and descendant on a single line cannot found a fusion alone.
  const fusion =
    groups &&
    groups.some((a) =>
      groups.some(
        (b) =>
          a !== b &&
          ![a, b].includes(tree.nearestAncestor([a, b], Infinity)?.id ?? ''),
      ),
    )
  const dominant = [...counts].find(
    ([id, n]) => id !== 'unrecorded' && !young.has(id) && n * 100 >= total * 60,
  )?.[0]
  const sources = fusion
    ? groups
    : (independent || distinct) && dominant
      ? [dominant]
      : undefined
  if (!sources) return
  const reason = fusion ? 'fusion' : 'branch'
  const same =
    old &&
    old.reason === reason &&
    old.sources.length === sources.length &&
    sources.every((id, i) => id === old.sources[i])
  const years = independent && !fusion ? 30 : same ? old.years + 1 : 1
  return { reason, owner: b.ownerId, years, sources, parent: '', carry: {} }
}

function establish(w: World, b: Base, path: Local, tree: typeof initialTree) {
  const nodes = w.culturalEvolution!.nodes
  const existing = nodes.find(
    (node) =>
      node.reason === path.reason &&
      node.origin === b.id &&
      Object.keys(node.sources).length === path.sources.length &&
      path.sources.every((id) => Object.hasOwn(node.sources, id)),
  )
  if (existing) return existing.id
  let parent = tree.nearestAncestor(path.sources, Infinity)?.id
  if (!parent) {
    parent = 'region-' + b.bodyId
    if (!nodes.some((node) => node.id === parent)) {
      nodes.push({
        id: parent,
        name: bodyNames[b.bodyId] ?? b.bodyId,
        parent: 'root',
        distance: 40,
        day: w.day,
        origin: b.bodyId,
        reason: 'regional',
        sources: {},
      })
    }
  }
  const name =
    b.name +
    (path.reason === 'branch' ? '系' : '共生') +
    (nodes.some((node) => node.origin === b.id)
      ? '第' + (nodes.length + 1) + '世代'
      : '')
  const id = 'local-' + nodes.length
  const sources = Object.fromEntries(
    path.sources.map((source) => [source, b.cultures!.people[source]]),
  )
  nodes.push({
    id,
    name,
    parent,
    distance: path.reason === 'branch' ? 5 : 6,
    day: w.day,
    origin: b.id,
    reason: path.reason,
    sources,
  })
  record(
    w,
    'development',
    b.name + 'で' + name + '文化が成立',
    [b.ownerId, b.id],
    b.bodyId,
  )
  return id
}

// Plan using the same pre-conversion census, then assign a single route
// per site. Travel manifests are excluded by construction.
export function evolveCultures(w: World) {
  if (
    w.scenario !== 'countries' ||
    (w.day - START_DAY) % year ||
    w.day === START_DAY ||
    w.culturalEvolution?.day === w.day
  )
    return
  reviewBelonging(w)
  const prior = w.culturalEvolution
  const nodes = prior?.nodes ?? []
  const tree = nodes.length
    ? createCultureTree([...initialCultures, ...nodes])
    : initialTree
  const young = new Set(
    nodes.filter((n) => w.day - n.day < 50 * year).map((n) => n.id),
  )
  const local: Record<string, Local> = {}
  const fusing = new Set<string>()
  for (const b of baseIndex(w).all) {
    if (
      b.kind !== 'colony' ||
      b.status !== 'stable' ||
      (b.cultures?.local ?? b.stability ?? 0) < 70 ||
      !b.cultures?.total
    )
      continue
    const path = localCandidate(
      w,
      b,
      prior?.day === w.day - year ? prior.local[b.id] : undefined,
      tree,
      young,
    )
    if (!path) continue
    local[b.id] = path
    if (path.reason === 'fusion' && path.years >= 30) fusing.add(b.id)
  }
  w.culturalEvolution = { day: w.day, nodes, local }
  reviewParentCultures(w, tree, young, fusing)
  for (const id in local) {
    const path = local[id]
    if (path.years < 30) continue
    const b = w.bases[id]
    const national = w.commonEducation?.[b.ownerId]?.candidate
    if (
      path.reason === 'branch' &&
      national &&
      national.years >= 20 &&
      (national.sources.includes(path.sources[0]) ||
        national.parent === path.sources[0])
    )
      continue
    if (!path.parent) path.parent = establish(w, b, path, tree)
    convert([{ id, ledger: b.cultures! }], path)
  }
  if (nodes.length) {
    const totals: CulturePopulation = {}
    for (const b of baseIndex(w).all) {
      for (const id in b.cultures?.people)
        totals[id] = (totals[id] ?? 0) + b.cultures!.people[id]
    }
    for (const node of nodes) {
      if (node.reason === 'regional') continue
      const history = (node.history ??= [])
      if (history.length >= 64)
        node.history = history.filter((_, i) => i % 2 === 0)
      node.history!.push([w.day, totals[node.id] ?? 0])
    }
  }
}
