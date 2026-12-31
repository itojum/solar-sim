import { expect, it, vi } from 'vitest'
import { exportWorld } from '../sim/worldSnapshot'
import { automation, exportEquipment, workers } from '../sim/workplaceColumns'
import type { Equipment } from '../sim/methods'
import { closeRegions, regionalBooks } from '../sim/regionalBooks'
import { layOutBusiness } from '../sim/shapes'
import { plannedSkill, withSkills } from '../sim/skillPlans'
import { captureSkills, workplaceData } from '../sim/skillSnapshot'
import type { Base, World } from '../sim/types'
import { Monthly, transfers, type MonthlyPacket } from './monthly'

function close(monthly: Monthly, world: World) {
  const b = world.bases.b0
  monthly.advance(29, () => {
    const book = regionalBooks!
    book.record([{ site: b, shop: b.businesses!.浄水施設, weight: 1 }])
    book.current.skills = captureSkills(world, [b])
  })
  monthly.advance(0, () => {})
}

it.for([false, true])(
  'isolates a replacement shop from the old closing and its JSON save (shared=%s)',
  (shared, { onTestFinished }) => {
    vi.stubGlobal('crossOriginIsolated', shared)
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const queue: MonthlyPacket[] = []
    const worker = {
      postMessage(data: MonthlyPacket, transfer: Transferable[]) {
        queue.push(structuredClone(data, { transfer }))
      },
    } as Worker
    const monthly = new Monthly(worker)
    function deliver() {
      expect(queue).toHaveLength(1)
      const data = queue.shift()!
      closeRegions(data.page)
      worker.onmessage!(
        new MessageEvent('message', {
          data: structuredClone(data, { transfer: transfers(data.page) }),
        }),
      )
    }

    const old = Object.assign(layOutBusiness(), {
      workers: 8,
      openings: 20,
      trainedLimit: 2,
      profit: 41,
    })
    const levels = { automation: 5 } as Equipment['levels']
    const gear = { levels } as Equipment
    const b = { id: 'b0' } as Base
    b.businesses = { 浄水施設: old }
    b.equipment = { 浄水施設: gear }
    b.serviceMarket = {
      '教育・職業訓練': { need: 1, served: 1 },
      情報通信: { need: 1, served: 1 },
    } as Base['serviceMarket']
    const world = { day: 30 } as World
    world.bases = { b0: b }
    world.factions = {}
    const original = JSON.stringify(b)
    close(monthly, world)
    const { storage } = workplaceData(world)
    expect(storage.page.buffer instanceof SharedArrayBuffer).toBe(shared)
    const first = storage.columns.generation.findIndex((n) => n !== 0)
    expect(storage.columns.workers[first]).toBe(8)
    expect(storage.columns.automation[first]).toBe(5)
    const save = JSON.parse(JSON.stringify(exportWorld(world))) as World
    expect(JSON.stringify(save.bases.b0)).toBe(original)

    // Replace the shop under the same name, keeping the equipment object.
    const next = Object.assign(layOutBusiness(), {
      workers: 4,
      openings: 9,
      trainedLimit: 1,
      profit: 53,
    })
    b.businesses!.浄水施設 = next
    gear.levels = { ...exportEquipment(gear).levels, automation: 10 }
    world.day += 30
    deliver()
    withSkills(world, () => {
      expect(plannedSkill('b0', 0)).toBe(0.75)
      expect(plannedSkill('b0', 2)).toBeCloseTo(18 * 0.21)
    })
    close(monthly, world)
    old.workers = old.openings = 0
    levels.automation = 1
    expect(workers(next)).toBe(4)
    expect(automation(gear.levels)).toBe(10)
    deliver()

    // Interleave the restored world with the same IDs in a fresh controller.
    save.day += 30
    close(new Monthly(), save)
    expect(workplaceData(save).storage.page.buffer).not.toBe(
      storage.page.buffer,
    )
    expect(save.skillPlan!.rows.b0[0]).toBe(0.75)
    expect(save.skillPlan!.rows.b0[2]).toBeCloseTo(18 * 0.21)
    expect(world.skillPlan!.rows.b0[0]).toBe(1)
    expect(world.skillPlan!.rows.b0[2]).toBeCloseTo(8 * 0.385)
    const savedBase = exportWorld(world).bases.b0
    expect(savedBase.businesses!.浄水施設.profit).toBe(53)
    expect(savedBase.businesses!.浄水施設.workers).toBe(4)
    expect(savedBase.equipment!.浄水施設.levels.automation).toBe(10)
  },
)
