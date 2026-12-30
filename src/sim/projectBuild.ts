import { phases, projects } from '../data/engineering'
import { environments } from '../data/environments'
import { resources, record } from './core'
import { localTech } from './localTech'
import { projectScale, landWait, type Works } from './projects'
import { laborEfficiency } from './staffingFactor'
import type { engine } from '../wasm/engine'
import type { Base, Business, World } from './types'

const reasons = [
  '次期計画の技術・立地条件待ち',
  '失伝した設計技術の再取得待ち',
  '封鎖・退避・復旧待ち',
  '軌道へ搬出する造船所が必要',
  '現地の技術者不足',
  '既設設備の保守を優先',
  landWait,
  '建材・補給物資の入荷待ち',
  '発電事業者の資金不足・休業',
  '建設中',
  'モジュール供用開始',
]
const items = [0, 1, 2, 4, 5, 6, 9, 10, 16, 22, 23, 39]
const goods = 72
const lots = goods + items.length * 6
const width = lots + 22
type Position = {
  energy: number
  used: number
  inputs: number
  localEnergy: number
  metal: number
  copper: number
}

const catalog = 3 * phases.length

function writeCatalog(rows: number[] | Float64Array) {
  let i = 0
  for (const phase of phases) {
    rows[i++] = projects[phase].months
    rows[i++] = projects[phase].max
    rows[i++] = projectScale[phase]
  }
}

// Both hosts use the same offsets. In a combined close, the kernel already
// has the new stock, use, inputs and prices; only local reserves and raw
// material costs need to be provided by the site.
function writeSite(w: World, b: Base, rows: number[] | Float64Array, at: number, market: boolean) {
  const g = b.grid!, p = b.plant!
  const x = b.works,
    env = environments[b.bodyId],
    t = localTech(b, w.factions[b.ownerId]),
    l = b.labor
  const dock = b.facilities[5],
    yard = b.businesses?.造船所
  const seller = b.businesses?.[b.facilities[2]?.type]
  rows[at + 0] = +(b.kind === 'city')
  rows[at + 1] = +(b.kind === 'colony')
  rows[at + 2] = +(b.kind === 'station')
  rows[at + 3] = +!!b.unmanned
  rows[at + 4] = +!!b.ring
  rows[at + 5] = +!!b.blockade
  rows[at + 6] = +(b.status === 'evacuating')
  rows[at + 7] = b.damage
  rows[at + 8] = b.population
  rows[at + 9] = b.academy?.engineers ?? 0
  rows[at + 10] = b.industry ?? 0.01
  rows[at + 11] = b.industry ?? 1
  rows[at + 12] = b.maintenancePaid ?? 1
  rows[at + 13] = +(env?.medium === 'rock' || env?.medium === 'ice')
  rows[at + 14] = env?.gravity ?? 0
  rows[at + 15] = env?.pressure ?? 0
  rows[at + 16] = t.terraform
  rows[at + 17] = t.energy
  rows[at + 18] = t.shipbuilding
  rows[at + 19] = t.life
  rows[at + 20] = dock?.level ?? 0
  rows[at + 21] = +(dock?.type === '造船所')
  rows[at + 22] = b.shipOrders?.length ?? 0
  rows[at + 23] = dock?.level ? laborEfficiency(b, '造船所') : 0
  rows[at + 24] = b.habitat?.level ?? 1
  rows[at + 25] = +!!b.construction
  rows[at + 26] = l?.force ?? 0
  rows[at + 27] = l?.unemployment ?? 0
  rows[at + 28] = l?.vacancyRate ?? 0
  rows[at + 29] = l?.reference ?? 0.15
  rows[at + 30] = b.externalCapital ?? 0
  rows[at + 31] = b.infrastructure?.coverage ?? 1
  rows[at + 32] = g.tech
  rows[at + 33] = g.au ?? 9
  rows[at + 34] = g.nuclear
  rows[at + 35] = g.material
  rows[at + 36] = g.maintenance
  rows[at + 37] = b.normalEnergy
  rows[at + 38] = yard?.rate ?? 1
  rows[at + 39] = +(yard?.state === '閉鎖' || yard?.state === '休止')
  rows[at + 40] = +(!seller || seller.state === '閉鎖' || seller.state === '休止')
  rows[at + 41] = seller?.arrears ?? 0
  rows[at + 42] = seller?.reserves ?? 0
  rows[at + 43] = seller?.reinvested ?? 0
  rows[at + 44] = p.privateOrders ?? 0
  rows[at + 45] = 0
  rows[at + 46] = 0
  rows[at + 47] = 0
  rows[at + 48] = +!!x
  rows[at + 49] = +(x?.owner === b.ownerId)
  rows[at + 50] = x?.condition ?? 1
  rows[at + 51] = 0
  rows[at + 52] = 0
  rows[at + 53] = 0
  rows[at + 54] = x?.units ?? 0
  rows[at + 55] = x?.done ?? 0
  rows[at + 56] = x?.spent ?? 0
  rows[at + 57] = x?.transport ?? 0
  rows[at + 58] = x?.power ?? 0
  rows[at + 59] = x?.metal ?? 0
  rows[at + 60] = x?.job ? phases.indexOf(x.job) + 1 : 0
  rows[at + 61] = x?.release ?? 0
  rows[at + 62] = 0
  rows[at + 63] = 0
  rows[at + 64] = 0
  rows[at + 65] = 0
  for (let i = 0; i < phases.length; i++) rows[at + 66 + i] = x?.installed[phases[i]] ?? 0
  let j = at + goods
  for (const id of items) {
    if (!market) {
      rows[j] = p.stock[id]
      rows[j + 1] = p.used[id]
      rows[j + 2] = p.inputs[id]
      rows[j + 5] = id < 5 ? b.stock[resources[id]] : 0
    }
    rows[j + 4] = id < 5 ? b.reserves[resources[id]] : 0
    if (!market || id < 5) rows[j + 3] = p.unitCost?.[id] ?? p.price[id]
    j += 6
  }
  return seller
}

// Grid, maintenance, atmosphere and construction share a utility account and
// the same physical inventory. The next month sees the completed module.
export function projectBuild(w: World, sites: Base[]) {
  const rows: number[] = []
  const positions = new Map<Base, Position>()
  for (const b of sites) {
    const g = b.grid,
      p = b.plant
    if (!g || !p || b.status === 'abandoned') continue
    if (!rows.length) writeCatalog(rows)
    const at = rows.length
    const energy = at + goods + 12
    positions.set(b, {
      energy,
      used: energy + 1,
      inputs: energy + 2,
      localEnergy: energy + 5,
      metal: at + goods + 11,
      copper: at + goods + 36,
    })
    writeSite(w, b, rows, at, false)
    rows.length = at + width
    rows.fill(0, at + lots)
  }
  return {
    rows,
    positions,
    post(data: Float64Array) {
      // Keep event and lot insertion order identical to the sequential close.
      for (const [b, pos] of positions) {
        postSite(w, b, data, pos.energy - goods - 12, false)
      }
    },
  }
}

function postSite(w: World, b: Base, data: Float64Array, k: number, incremental: boolean) {
  const g = b.grid!,
    p = b.plant!
  g.nuclear = data[k + 34]
  g.material = data[k + 35]
  g.maintenance = data[k + 36]
  if (data[k + 45]) {
    const s = b.businesses![b.facilities[2].type]
    s.reserves = data[k + 42]
    s.reinvested = data[k + 43]
  }
  if (data[k + 46] && !incremental) p.privateOrders = data[k + 44]
  for (let i = 0; i < items.length; i++) {
    const id = items[i],
      j = k + goods + 6 * i
    p.stock[id] = data[j]
    p.used[id] = data[j + 1]
    p.inputs[id] = data[j + 2]
    if (id < 5) b.stock[resources[id]] = data[j + 5]
  }
  if (p.inputLots)
    for (let i = 0; i < data[k + 47]; i++) {
      const j = k + lots + 2 * i
      p.inputLots.push(2, items[data[j]], data[j + 1])
    }
  if (!data[k + 48]) return
  const x: Works = (b.works ??= {
    owner: b.ownerId,
    condition: 1,
    localControl: 0,
    orbitalMW: 0,
    ringSeats: 0,
    installed: {
      dome: 0,
      local: 0,
      global: 0,
      orbit: 0,
      ring: 0,
      swarm: 0,
    },
    done: 0,
    spent: 0,
    reason: '計画を検討中',
    units: data[k + 54],
    transport: 0,
    power: 0,
    metal: 0,
  })
  if (data[k + 65]) {
    x.owner = b.ownerId
    record(
      w,
      'development',
      b.name + 'の建設事業を承継',
      [b.ownerId, b.id],
      b.bodyId,
    )
  }
  x.condition = data[k + 50]
  x.localControl = data[k + 51]
  x.orbitalMW = data[k + 52]
  x.ringSeats = data[k + 53]
  x.done = data[k + 55]
  x.spent = data[k + 56]
  x.transport = data[k + 57]
  x.power = data[k + 58]
  x.metal = data[k + 59]
  if (data[k + 62]) x.release = data[k + 61]
  x.reason = reasons[data[k + 63]]
  const job = phases[data[k + 60] - 1]
  if (data[k + 64]) {
    x.installed[job] = data[k + 66 + data[k + 60] - 1]
    delete x.job
    record(
      w,
      'development',
      b.name +
        'で' +
        projects[job].name +
        ' 第' +
        x.installed[job] +
        '区画が稼働',
      [b.ownerId, b.id],
      b.bodyId,
    )
  } else x.job = job
}

// A project shares its seller with the equipment book. The link records the
// actual opening balance used by Zig, so a subsequent robot loan can be
// handled in the original order without ever posting a stale debit.
const link = 8
export function projectWords(areas: number, sites: number) {
  return catalog * areas + (width + link) * sites
}

export function prepareProjects(
  w: World,
  sites: Base[],
  eligible: (site: Base) => boolean,
  cash: (shop: Business) => number,
  monthly: NonNullable<typeof engine>['production'],
) {
  let count = 0
  for (const b of sites) if (b.grid && eligible(b)) count++
  if (!count) return
  const data = monthly.allocate(projectWords(1, count))
  const rows = data.subarray(link * count)
  writeCatalog(rows)
  let index = 0
  for (let i = 0; i < sites.length; i++) {
    const b = sites[i]
    if (!b.grid || !eligible(b)) continue
    const seller = writeSite(w, b, rows, catalog + width * index, true)
    data[link * index] = i
    data[link * index + 1] = seller ? cash(seller) : -1
    index++
  }
  let next = 0
  return {
    data,
    post(b: Base, site: number) {
      // Posted exactly once in site order. Skip entries consumed by construction.
      while (next < count && data[link * next] < site) next++
      if (next === count || data[link * next] !== site) return false
      const row = next++, j = row * link, k = catalog + width * row
      const seller = b.businesses?.[b.facilities[2]?.type]
      let cash = seller?.reserves ?? 0
      if (cash > data[j + 2] || b.damage !== rows[k + 7]) return false
      // Construction and a smaller robot loan can only reduce the utility's
      // funds. If every accepted invoice still fits, rejected purchases stay
      // rejected. Apply in order to preserve rounding and intermediate bills.
      if (rows[k + 45]) {
        let spent = seller?.reinvested ?? 0, orders = b.plant!.privateOrders ?? 0
        for (let t = 0; t < 5; t++) {
          const cost = data[j + 3 + t]
          if (cost < 0) continue
          if (cost > cash) return false
          cash -= cost
          spent += cost
          if (t === 0 || t === 4) orders += cost
        }
        rows[k + 42] = cash
        rows[k + 43] = spent
        if (rows[k + 46]) b.plant!.privateOrders = orders
      }
      postSite(w, b, rows, k, true)
      return true
    },
  }
}
