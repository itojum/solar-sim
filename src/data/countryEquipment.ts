import type { ToolLevel } from '../sim/workstations'

// Initial contract index and installed equipment, not measured productivity.
// These inputs only set the opening conditions. Markets determine later prices.
function equipment(
  index: number,
  manufacturing: ToolLevel,
  offices: ToolLevel,
  farm: ToolLevel,
) {
  return { index, tools: [manufacturing, offices, farm] as const }
}
export const countryEquipment: Record<string, ReturnType<typeof equipment>> = {
  us: equipment(2.1, 5, 5, 5),
  ca: equipment(1.23, 4, 5, 5),
  mx: equipment(1.1, 3, 3, 3),
  br: equipment(0.57, 3, 3, 3),
  ar: equipment(1.3, 3, 3, 3),
  eg: equipment(0.34, 1, 0, 1),
  et: equipment(0.2, 0, 0, 0),
  ng: equipment(0.24, 0, 0, 0),
  za: equipment(0.44, 2, 2, 2),
  cn: equipment(1.1, 4, 3, 2),
  jp: equipment(1, 3, 4, 4),
  in: equipment(0.2, 1, 0, 1),
  id: equipment(0.3, 2, 1, 2),
  vn: equipment(0.32, 2, 1, 2),
  th: equipment(0.55, 2, 1, 2),
  tr: equipment(1.2, 3, 3, 3),
  sa: equipment(1.5, 4, 4, 4),
  kr: equipment(0.8, 3, 5, 4),
  de: equipment(1.25, 4, 5, 5),
  fr: equipment(1, 4, 4, 5),
  gb: equipment(0.94, 4, 5, 5),
  ru: equipment(1, 3, 3, 3),
  it: equipment(1, 4, 4, 5),
  es: equipment(1.18, 4, 4, 5),
  au: equipment(1.4, 5, 5, 5),
}
