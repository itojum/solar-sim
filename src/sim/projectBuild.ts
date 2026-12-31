import * as jobFields from './workplaceColumns'
import { phases, projects } from '../data/engineering'
import { environments } from '../data/environments'
import { resources, record } from './core'
import { localTech } from './localTech'
import { projectScale, landWait, type Works } from './projects'
import { laborEfficiency } from './staffingFactor'
import type { Base, World } from './types'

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

// Grid, maintenance, atmosphere and construction share a utility account and
// the same physical inventory. The next month sees the completed module.
export function projectBuild(w: World, sites: Base[]) {
  const rows: number[] = []
  const positions = new Map<Base, Position>()
  for (const b of sites) {
    const g = b.grid,
      p = b.plant
    if (!g || !p || b.status === 'abandoned') continue
    if (!rows.length)
      for (const phase of phases)
        rows.push(
          projects[phase].months,
          projects[phase].max,
          projectScale[phase],
        )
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
    const x = b.works,
      env = environments[b.bodyId],
      t = localTech(b, w.factions[b.ownerId]),
      l = b.labor
    const dock = b.facilities[5],
      yard = b.businesses?.造船所
    const seller = b.businesses?.[b.facilities[2]?.type]
    rows.push(
      +(b.kind === 'city'),
      +(b.kind === 'colony'),
      +(b.kind === 'station'),
      +!!b.unmanned,
      +!!b.ring,
      +!!b.blockade,
      +(b.status === 'evacuating'),
      b.damage,
      b.population,
      b.academy?.engineers ?? 0,
      b.industry ?? 0.01,
      b.industry ?? 1,
      b.maintenancePaid ?? 1,
      +(env?.medium === 'rock' || env?.medium === 'ice'),
      env?.gravity ?? 0,
      env?.pressure ?? 0,
      t.terraform,
      t.energy,
      t.shipbuilding,
      t.life,
      dock?.level ?? 0,
      +(dock?.type === '造船所'),
      b.shipOrders?.length ?? 0,
      dock?.level ? laborEfficiency(b, '造船所') : 0,
      b.habitat?.level ?? 1,
      +!!b.construction,
      l?.force ?? 0,
      l?.unemployment ?? 0,
      l?.vacancyRate ?? 0,
      l?.reference ?? 0.15,
      b.externalCapital ?? 0,
      b.infrastructure?.coverage ?? 1,
      g.tech,
      g.au ?? 9,
      g.nuclear,
      g.material,
      g.maintenance,
      b.normalEnergy,
      yard?.rate ?? 1,
      +(jobFields.state(yard) === '閉鎖' || jobFields.state(yard) === '休止'),
      +(!seller || jobFields.state(seller) === '閉鎖' || jobFields.state(seller) === '休止'),
      seller?.arrears ?? 0,
      seller?.reserves ?? 0,
      seller?.reinvested ?? 0,
      p.privateOrders ?? 0,
      0,
      0,
      0,
      +!!x,
      +(x?.owner === b.ownerId),
      x?.condition ?? 1,
      0,
      0,
      0,
      x?.units ?? 0,
      x?.done ?? 0,
      x?.spent ?? 0,
      x?.transport ?? 0,
      x?.power ?? 0,
      x?.metal ?? 0,
      x?.job ? phases.indexOf(x.job) + 1 : 0,
      x?.release ?? 0,
      0,
      0,
      0,
      0,
    )
    for (const phase of phases) rows.push(x?.installed[phase] ?? 0)
    for (const id of items) {
      const r = resources[id]
      rows.push(
        p.stock[id],
        p.used[id],
        p.inputs[id],
        p.unitCost?.[id] ?? p.price[id],
        id < 5 ? b.reserves[r] : 0,
        id < 5 ? b.stock[r] : 0,
      )
    }
    rows.length = at + width
    rows.fill(0, at + lots)
  }
  return {
    rows,
    positions,
    post(data: Float64Array) {
      // Keep event and lot insertion order identical to the sequential close.
      for (const [b, pos] of positions) {
        const k = pos.energy - goods - 12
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
        if (data[k + 46]) p.privateOrders = data[k + 44]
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
        if (!data[k + 48]) continue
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
    },
  }
}
