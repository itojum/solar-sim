import { localTech } from './localTech'
import { services } from './services'
import { basicItems } from './basicCatalog'
import { installed } from './industry'
import type { Base, Faction } from './types'

// Product indices are persistent save-file IDs. A site may share one plant
// across several related recipes, but not across unrelated industries.
const lines: Record<string, number[]> = {
  冶金工場: [15, 16],
  建材工場: [17, 33],
  化学工場: [18, 19, 20],
  電子部品工場: [21, 24],
  電力機器工場: [22, 23],
  機械工場: [25, 26],
  生命維持設備工場: [27],
  医薬品工場: [28],
  消費財工場: [29, 30, 32],
  食品工場: [31],
  宇宙機工場: [34, 35, 36],
  軍需工場: [37, 38],
  核燃料工場: [39],
}
const names = Object.keys(lines)
const kiln = '建材工場'
const lookup: string[] = []
for (const name of names) for (const i of lines[name]) lookup[i] = name
export function factoryFor(i: number): string | undefined {
  return lookup[i]
}
export function factorySlots(b: Base, f: Faction) {
  if (b.kind === 'station') return 0
  if (b.kind === 'city') return names.length - 1
  if (b.unmanned) return localTech(b, f).automation >= 5 ? 2 : 1
  const scale = Math.min(installed(b), b.population / 500)
  return Math.min(
    8,
    Math.floor(Math.log2(1 + scale * 2) + localTech(b, f).automation * 0.25),
  )
}
export function registerFactories(b: Base, f: Faction) {
  if (b.factories) return
  if (b.kind === 'city') {
    const omitted = Number(b.id.slice(1)) % 2 ? '軍需工場' : '核燃料工場'
    b.factories = names.filter((n) => n !== omitted)
    return
  }
  const p = b.plant
  // Settlers land with a small kiln. Without it nothing could be built until
  // finished material arrived from another port.
  const start = b.kind === 'station' ? [] : [kiln]
  b.factories = start
  if (!p) return
  const output = (n: string) =>
    lines[n].reduce((s, i) => s + (p.made[i] || 0), 0)
  const running = names
    .filter((n) => n !== kiln && output(n) > 0)
    .sort((a, c) => output(c) - output(a))
    .slice(0, factorySlots(b, f))
  b.factories = start.concat(running)
}
export function enterprises(b: Base): string[] {
  const names = b.facilities
    .filter((site, i) => i !== 5 && site.level > 0)
    .map((site) => site.type)
    .concat(b.factories ?? [])
  if (b.facilities[5]?.level) names.push('造船所')
  if (!b.unmanned && b.population > 0 && b.status !== 'abandoned') {
    if (b.academy?.active) names.push('大学', '研究所')
    for (const name of services)
      if (
        (b.serviceDemand ?? 0) > 0 ||
        b.businesses?.[name] ||
        (name === '医療' && b.insurance?.coverage)
      )
        names.push(name)
  }
  return names
}
export function factoryItems(name: string): readonly number[] {
  return lines[name] ?? basicItems(name)
}
