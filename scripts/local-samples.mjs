// Inclusive counts are per stack, not per activation. In particular, recursive
// frames and several matching names in the same module count only once.
export function samples(profile, kind, map) {
  const cpu = kind === 'cpu'
  if (!cpu && kind !== 'heap') throw Error('unknown sample kind')
  const nodes = cpu && new Map(profile.nodes.map(n => [n.id, n]))
  const self = Object.create(null)
  const inclusive = Object.create(null)
  let total = 0
  function visit(node, parents) {
    const { url, functionName, lineNumber, columnNumber } = node.callFrame
    const name = functionName.replace(/\$\d+$/, '') || '(anonymous)'
    const source = url.endsWith('/sim.mjs') && lineNumber >= 0 && columnNumber >= 0
      ? map.findEntry(lineNumber, columnNumber).originalSource
      : undefined
    const module = source?.replace(/^.*\/src\//, 'src/') ?? 'runtime'
    const key = module + ' ' + name
    const stack = [...parents, key]
    const value = cpu ? (node.hitCount ?? 0) : node.selfSize
    if (value) {
      total += value
      self[key] = (self[key] ?? 0) + value
      for (const frame of new Set(stack)) inclusive[frame] = (inclusive[frame] ?? 0) + value
    }
    for (const child of node.children ?? []) visit(cpu ? nodes.get(child) : child, stack)
  }
  visit(cpu ? profile.nodes[0] : profile.head, [])
  if (!total) throw Error('診断標本がありません')
  return { total, self, inclusive }
}
