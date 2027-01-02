import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { found } from './economy'
import { declareWar, conflicts } from './politics'
import { arrivals } from './logistics'
import { attachDeployment, deploymentFor, restoreCampaigns } from './warOrders'
import type { World } from './types'

function fixture() {
  const w = coldWorld(2026)
  const target = found(w, w.factions.f1, 'colony', 'moon', '月面港', 20000)
  declareWar(w, w.factions.f0, [w.bases.b0], target, '航路の支配権')
  const war = w.wars[0]
  return { w, war, ship: w.ships[war.shipId] }
}
it('復元前の二国間戦争から戦域と命令を復元し、補給と講和を維持する', () => {
  const { w, war, ship } = fixture()
  war.supply = 87
  war.siege = 7
  const saved = JSON.parse(JSON.stringify(w)) as World
  delete saved.wars[0].campaign
  restoreCampaigns(saved)
  expect(saved.wars[0]).toEqual(war)
  expect(war.campaign!.fronts[0].body).toBe('moon')
  for (const world of [w, saved]) {
    world.day = world.ships[ship.id].route!.arrive
    arrivals(world)
    world.ships[ship.id].strength = 1e4
    for (let i = 0; i < 12 && world.wars.length; i++) {
      world.day += 30
      conflicts(world)
    }
    expect(deploymentFor(world, ship.id)).toBeUndefined()
  }
  expect(saved.relations).toEqual(w.relations)
  expect(saved.postwar).toEqual(w.postwar)
  expect(saved.bases[war.targetId].damage).toBe(w.bases[war.targetId].damage)
  expect(saved.bases[war.targetId].ownerId).toBe('f0')
})
it('防衛側の増援と第二戦域を保存し同一艦隊の二重命令を拒否する', () => {
  const { w, war, ship } = fixture()
  w.ships.help = {
    ...ship,
    id: 'help',
    ownerId: 'f2',
    originId: 'b2',
    targetId: 'b0',
  }
  expect(attachDeployment(w, war, 'help', 'b0', '保証')).toBe(true)
  expect(attachDeployment(w, war, 'help', 'b0', '保証')).toBe(false)
  expect(war.campaign!.participants[2].side).toBe('defender')
  expect(war.campaign!.fronts[1].body).toBe('earth')
  const saved = JSON.parse(JSON.stringify(w)) as World
  restoreCampaigns(saved)
  expect(deploymentFor(saved, 'help')?.campaign).toEqual(war.campaign)
  saved.wars[0].campaign!.orders.push(war.campaign!.orders[0])
  expect(() => restoreCampaigns(saved)).toThrow(/二重予約/)
})
