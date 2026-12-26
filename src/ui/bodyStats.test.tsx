import { start, visit } from './navigation'
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { techs } from '../sim/core'
import { bodyPopulation, bodySummary, systemShares } from '../sim/bodyStats'
import type { Save, Request, Response } from '../worker/types'
import { populationRows } from './populationRows'
import Analysis from './Analysis'

it('counts residents separately from visitors, stocks and facilities by body', () => {
  const w = createWorld(2026)
  w.bases.b0.visitors = 456
  const bases = Object.values(w.bases)
  const earth = bodySummary(w, 'earth')
  expect(earth.visitors).toBe(456)
  expect(earth.residents).toBe(
    Math.round(bases.reduce((sum, b) => sum + b.population, 0)),
  )
  expect(earth.units).toBe(
    bases.reduce(
      (sum, b) => sum + b.facilities.length + Number(!!b.habitat),
      0,
    ),
  )
  expect(earth.stock.fuel).toBeCloseTo(
    bases.reduce((sum, b) => sum + b.stock.fuel, 0),
  )
  expect(bodyPopulation(w)).toEqual({ earth: earth.residents })
  expect(bodySummary(w, 'titan').bases).toHaveLength(0)
})
it('never invents pre-migration observations and preserves same-day changes', () => {
  const w = createWorld(2026)
  const save: Save = {
    version: 1,
    world: w,
    series: [{ day: w.day - 1, data: {} }],
  }
  expect(populationRows(save)).toEqual([
    { day: w.day, population: bodyPopulation(w) },
  ])
  save.series.push(
    { day: w.day, data: {}, population: { mars: 3 } },
    { day: w.day, data: {}, population: { mars: 6 } },
  )
  const rows = populationRows(save)
  expect(rows).toHaveLength(2)
  expect(rows[1].day).toBeGreaterThan(rows[0].day)
  expect(rows[1].population.mars).toBe(6)
})
it('shows a linked body even without previous records', () => {
  const noop = () => {}
  const html = [['基本情報'], ['天体環境'], ['人口'], ['資源', '備蓄']]
    .map(([page, part]) =>
      renderToStaticMarkup(
        <Analysis
          save={{ version: 1, world: createWorld(2026), series: [] }}
          nav={visit(start, {
            section: '天体統計',
            page,
            part,
            body: 'europa',
          })}
          navigate={noop}
          inspectBody={noop}
          jump={noop}
          openShip={noop}
          send={noop}
          openBase={noop}
        />,
      ),
    )
    .join('')
  for (const label of [
    'エウロパのみ',
    '地球を除く',
    '資源備蓄',
    '環境と技術',
    '船舶の動き',
    '天体を見る',
  ])
    expect(html).toContain(label)
  expect(html).not.toMatch(/NaN|undefined/)
})
it('migrates five-field historical scores once and starts recording body populations on load', async () => {
  let snapshot: Save | undefined
  vi.stubGlobal('postMessage', (message: Response) => {
    if (message.type === 'analysis') snapshot = message.save
  })
  vi.stubGlobal('onmessage', null)
  try {
    await import('../worker/run')
    const w = createWorld(2026)
    for (const f of Object.values(w.factions)) {
      for (const t of techs.slice(5)) Reflect.deleteProperty(f.tech, t)
    }
    const original: Save = {
      world: w,
      fraction: 0,
      version: 1,
      series: [{ day: w.day - 1, data: { f0: [0, 0, 6, 0] } }],
    }
    const request = (data: Request) =>
      (globalThis.onmessage as (event: MessageEvent<Request>) => void)(
        new MessageEvent('message', { data: structuredClone(data) }),
      )
    for (let i = 0; i < 2; i++) {
      request({ type: 'start', save: snapshot ?? original, seed: 2026 })
      request({ type: 'analysis' })
      expect(snapshot!.series[0].data.f0[2]).toBe(6 + techs.length - 5)
      expect(snapshot!.series.at(-1)!.population).toEqual(bodyPopulation(w))
      expect(snapshot!.series).toHaveLength(2)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('counts completed interbody shipments only and leaves an empty denominator undefined on screen', () => {
  const w = createWorld(27)
  expect(systemShares(w, 'earth').out).toBeNull()
  w.flows = {
    'earth|moon': { ...w.bases.b0.stock },
    'moon|earth': { ...w.bases.b0.stock },
    'earth|earth': { ...w.bases.b0.stock },
  }
  expect(systemShares(w, 'moon')).toEqual({
    population: 0,
    production: 0,
    out: 0.5,
    inbound: 0.5,
  })
})
