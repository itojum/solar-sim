// Only instrument the diagnostic build. Exclude nested sections from their
// caller, e.g. index updates from agreement review and trades from bidding.
import { pathToFileURL } from 'node:url'

const sections = {
  agreements: { dueAgreements: 'review' },
  groundIndex: {
    mark: 'index', retire: 'index', resolve: 'index', visit: 'candidates',
  },
  ground: {
    groupContracts: 'index', rankContracts: 'index',
    prepareLots: 'lots', fillContracts: 'candidates', clearSpot: 'candidates',
    allocate: 'allocation', honor: 'execution', trade: 'execution',
    dispatch: 'delivery',
  },
}

function probe() {
  return {
    name: 'ground-timing',
    enforce: 'post',
    transform(source, id) {
      const file = id.match(/\/src\/sim\/(agreements|groundIndex|ground)\.ts$/)?.[1]
      if (!file) return
      const tree = this.parse(source)
      const edits = []
      function visit(node) {
        const method = node.type === 'MethodDefinition'
        if (method || node.type === 'FunctionDeclaration') {
          const body = method ? node.value.body : node.body
          const key = sections[file][method ? node.key.name : node.id?.name]
          if (typeof key === 'string') {
            edits.push([body.start + 1,
              `const previousSection = globalThis.groundSwitch('${key}'); try {`])
            edits.push([body.end - 1, '} finally { globalThis.groundSwitch(previousSection) }'])
          }
        }
        for (const child of Object.values(node)) {
          if (Array.isArray(child)) {
            for (const part of child) if (part?.type) visit(part)
          } else if (child?.type) visit(child)
        }
      }
      visit(tree)
      for (const [at, code] of edits.sort((a, b) => b[0] - a[0]))
        source = source.slice(0, at) + code + source.slice(at)
      return source
    },
  }
}

export async function groundReport(build, seed, days) {
  const rows = []
  for (const side of ['base', 'head']) {
    const bundle = await build(side, probe())
    const sim = await import(pathToFileURL(bundle).href)
    let current, since
    const totals = Object.fromEntries(
      Object.values(sections).flatMap(file => Object.values(file).map(key => [key, 0])),
    )
    globalThis.groundSwitch = (next) => {
      const now = performance.now()
      const previous = current
      if (previous) totals[previous] += now - since
      current = next
      since = now
      return previous
    }
    try {
      for (const length of [Math.min(1096, days), days]) {
        const world = sim.createWorld(seed)
        const monthly = new sim.Monthly()
        for (const key in totals) totals[key] = 0
        for (let day = 0; day < length; day++)
          monthly.advance(day % 30, () => sim.step(world))
      }
      if (Object.values(totals).some(n => !Number.isFinite(n)))
        throw Error('地上取引の区間計測に失敗')
      rows.push(totals)
    } finally {
      delete globalThis.groundSwitch
    }
  }
  console.log(`\n#### 地上取引の区間別参考値（同期、seed ${seed}、${days}日、計装あり、各1回）\n`)
  console.log('| 区間 | 比較元 ms | 変更後 ms |\n|---|---:|---:|')
  for (const [name, keys] of [
    ['索引維持・分類整列', ['index']],
    ['契約審査', ['review']],
    ['候補抽出（注文準備込み）', ['lots', 'candidates']],
    ['約定処理（配分・受渡込み）', ['allocation', 'execution', 'delivery']],
    ['うち配分', ['allocation']],
    ['うち決済・契約履行', ['execution']],
    ['うち受渡・記帳', ['delivery']],
  ]) {
    const times = rows.map(row => keys.reduce((n, k) => n + row[k], 0).toFixed(2))
    console.log('| ' + [name, ...times].join(' | ') + ' |')
  }
}
