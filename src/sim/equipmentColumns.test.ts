import { expect, it } from 'vitest'
import type { Equipment } from './methods'
import {
  automationAt, equipmentRow, machineFor, setSampleWindow, toolLevelAt,
  WorkplaceColumns, clusterStrength, exportEquipment, procedureLevel, setEquipment, toolLevel,
} from './workplaceColumns'

it('preserves equipment columns across growth, level replacement, release and ID reuse', () => {
  const store = new WorkplaceColumns()
  const levels = { automation: 1 } as Equipment['levels']
  const gear: Equipment = {
    levels, samples: 12, head: 66, procedures: 1.5, cluster: 0.01,
    tools: 0, commissioned: 0, reason: '',
  }
  const slot = { id: 1, generation: 1, name: '農場', gear, levels }
  const initial = structuredClone(gear)
  store.bind(slot)
  const row = equipmentRow(gear)
  expect(machineFor(gear, row)).toBe(row)
  expect(automationAt(gear, row)).toBe(1)
  expect(toolLevelAt(gear, row)).toBe(0)
  expect(gear.tools).toBeUndefined()
  expect(gear.samples).toBeUndefined()
  expect(Object.getOwnPropertyDescriptor(gear, 'procedures')?.get).toBeUndefined()
  expect(toolLevel(gear)).toBe(0)
  expect(procedureLevel(gear)).toBe(1.5)
  expect(exportEquipment(gear)).toStrictEqual(initial)
  store.bind({ id: store.page.capacity, name: '農場', generation: 2 })
  store.columns.cluster[1] = 0.5
  expect(clusterStrength(gear)).toBe(0.5)
  setSampleWindow(gear, row, 12, 0)
  setEquipment(gear, 'tools', 3)
  gear.levels = { ...levels, automation: 2 }
  expect(automationAt(gear, row)).toBe(2)
  const saved = exportEquipment(gear)
  expect(saved).toStrictEqual({ ...initial, levels: { automation: 2 }, head: 0, tools: 3, cluster: 0.5 })
  store.release(slot)
  expect(gear).toStrictEqual(saved)
  const next: Equipment = { levels, samples: 0, head: 0, reason: '' }
  store.bind({ ...slot, gear: next, generation: 3 })
  expect(machineFor(next, row)).toBe(equipmentRow(next))
  expect(toolLevel(next)).toBeUndefined()
  expect(clusterStrength(next)).toBe(0)
  expect(exportEquipment(next)).not.toHaveProperty('tools')
})
