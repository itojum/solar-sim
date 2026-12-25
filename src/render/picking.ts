export type Marker = {
  id: string
  x: number
  y: number
  r: number
  labelHeight?: number
}
export type Choices = { x: number; y: number; ids: string[] }

// Visual sizes are in real units. Interactions always use CSS pixels.
export function candidates(
  targets: Marker[],
  x: number,
  y: number,
  touch = false,
): string[] {
  const hits: { id: string; d: number }[] = []
  for (const t of targets) {
    const dx = x - t.x,
      dy = y - t.y
    if (t.labelHeight !== undefined) {
      if (Math.abs(dx) <= t.r + 3 && Math.abs(dy) <= t.labelHeight / 2 + 3)
        return [t.id]
      continue
    }
    const d = Math.hypot(dx, dy)
    if (d <= Math.max(touch ? 24 : 18, t.r + 3)) hits.push({ id: t.id, d })
  }
  hits.sort((a, b) => a.d - b.d)
  if (!hits.length) return []
  // Do not force a choice for a well-separated direct hit.
  const cutoff = hits[0].d + (touch ? 16 : 10)
  return [...new Set(hits.filter((h) => h.d <= cutoff).map((h) => h.id))]
}
