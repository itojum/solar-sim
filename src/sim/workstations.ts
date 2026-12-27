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
export type ToolLevel = 0 | 1 | 2 | 3 | 4 | 5
const output = [0.25, 0.5, 1, 2, 4, 8]
export function toolsAt(b: Base, name: string) {
  const level = b.equipment?.[name]?.tools
  if (level == null) return 1
  const potential = output[level]
  // Loss of power can disable advanced functions, never upgrade hand tools.
  if (potential <= 1) return potential
  const available =
    b.stock.energy > 0 ? (1 - b.damage) * (b.maintenancePaid ?? 1) : 0
  return 1 + (potential - 1) * available
}
