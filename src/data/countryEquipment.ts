import type { ToolLevel } from '../sim/workstations'

// Initial contracts, installed equipment and standard production lines per
// 1,000 residents. Scenario assumptions, not measured productivity.
// These inputs only set the opening conditions. Markets determine later prices.
function equipment(
  index: number,
  manufacturing: ToolLevel,
  offices: ToolLevel,
  farm: ToolLevel,
  linesPerThousand = 1,
) {
  return {
    index,
    linesPerThousand,
    tools: [manufacturing, offices, farm] as const,
  }
}
export const countryEquipment: Record<string, ReturnType<typeof equipment>> = {
  us: equipment(3.15, 5, 5, 5),
  ca: equipment(1.36, 4, 5, 5),
  mx: equipment(1.21, 3, 3, 3),
  br: equipment(0.4, 3, 3, 3, 1.05),
  ar: equipment(1.55, 3, 3, 3),
  eg: equipment(0.33, 1, 0, 1),
  et: equipment(0.115, 0, 0, 1, 0.6),
  ng: equipment(0.145, 0, 0, 1, 0.6),
  za: equipment(0.32, 2, 2, 2),
  cn: equipment(1.18, 4, 3, 2),
  jp: equipment(1.22, 3, 4, 4),
  in: equipment(0.16, 0, 0, 1, 0.85),
  id: equipment(0.16, 2, 1, 2),
  vn: equipment(0.23, 2, 1, 2),
  th: equipment(0.41, 2, 1, 2),
  tr: equipment(1.16, 3, 3, 3),
  sa: equipment(2.7, 4, 4, 4),
  kr: equipment(0.57, 3, 5, 4),
  de: equipment(1.23, 4, 5, 5),
  fr: equipment(1.17, 4, 4, 5),
  gb: equipment(1.05, 4, 5, 4),
  ru: equipment(1, 3, 3, 3),
  it: equipment(0.91, 4, 4, 5),
  es: equipment(1.28, 4, 4, 5),
  au: equipment(1.25, 5, 5, 5),
}
