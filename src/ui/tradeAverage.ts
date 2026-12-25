type Point = { day: number; value: (number | null)[] }
// Only consecutive complete settlements count. Annual samples and commands
// between settlements must not masquerade as monthly observations.
export function tradeAverage(points: Point[]) {
  const output: Point[] = []
  const window: Point[] = []
  for (const point of points) {
    if (window.length && point.day !== window.at(-1)!.day + 30)
      window.length = 0
    window.push(point)
    if (window.length > 12) window.shift()
    if (window.length === 12)
      output.push({
        day: point.day,
        value: point.value.map(
          (_, i) => window.reduce((sum, p) => sum + p.value[i]!, 0) / 12,
        ),
      })
  }
  return output
}
