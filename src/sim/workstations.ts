import * as jobFields from './workplaceColumns'
import { efficiencyGrade } from '../data/efficiency'
import type { Base } from './types'

// Tools are installed at a workplace. They describe the scope of one
// operator's work, independently of the fraction of jobs automated.
export const workstations = [
  '手作業',
  '動力工具',
  '専用機',
  '数値制御',
  '工程連携',
  '統合制御',
] as const
export const officeSystems = [
  '紙台帳',
  '機械集計',
  '単独端末',
  '部門網',
  '共通基盤',
  '統合処理',
] as const
export const farmTools = [
  '手耕',
  '畜力耕作',
  '小型農機',
  '大型農機',
  '精密農業',
  '自動農機',
] as const
export type ToolLevel = 0 | 1 | 2 | 3 | 4 | 5
const farmOutput = [0.16, 0.19, 1, 2, 4, 8]
export const toolOutput = [0.25, 0.5, 1, 1.5, 2.5, 4]
export function toolsAt(
  b: Base,
  name: string,
  level: ToolLevel | null | undefined = jobFields.toolLevel(b.equipment?.[name]),
) {
  if (level == null) return 1
  const potential = name === '農場' ? farmOutput[level] : toolOutput[level]
  // Loss of power can disable advanced functions, never upgrade hand tools.
  if (potential <= 1) return potential
  const available =
    b.stock.energy > 0 ? (1 - b.damage) * (b.maintenancePaid ?? 1) : 0
  return 1 + (potential - 1) * available
}

// Farmland has a fixed capacity. Mechanisation changes openings instead
// of multiplying harvests or dividing payroll per tonne a second time.
export function throughputAt(b: Base, name: string, level?: ToolLevel | null) {
  return name === '農場' ? 1 : toolsAt(b, name, level)
}

// Before the first payroll, infer prior earnings from the three kinds
// of installed equipment. All processing lines start at the same level.
// A missing sector contributes the standard productivity of one.
export function openingEarnings(b: Base) {
  if (b.kind !== 'city' || !b.equipment) return 1
  const line = b.factories?.find((name) => jobFields.toolLevel(b.equipment?.[name]) != null)
  const processing = line ? toolsAt(b, line) : 1
  const farm = toolsAt(b, '農場')
  const offices = toolsAt(b, '情報通信')
  return (farm * offices * processing) ** 0.2
}

export function farmLaborRatio(level: ToolLevel) {
  return farmOutput[level] / farmOutput[Math.min(5, level + 1)]
}

// Only the operator's share of extra output commands a wage premium.
// As controls take over, the same equipment serves more automated tasks.
export function operatorPremium(
  b: Base,
  name: string,
  scope: number,
  automation = jobFields.automation(b.equipment?.[name]?.levels) ?? 1,
) {
  if (scope <= 1) return scope
  const grade = efficiencyGrade(automation)
  return grade === 1 ? scope : scope ** (1 / grade)
}

// Networked tools combine tasks. Only the scope above the standard
// workstation scales quadratically. Old tools still constrain throughput.
export function systemScope(tools: number) {
  return 1 + Math.max(0, tools - 1) ** 2
}
