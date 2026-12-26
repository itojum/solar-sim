import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld } from '../sim'
import { products } from '../sim/products'
import { Origins } from './Origins'
import { PageSize } from './Pages'

it('ranks the producers of what a country consumed and always lists the country itself', () => {
  const w = createWorld(2026),
    a = w.bases.b0
  const [first, second] = Object.keys(w.factions).filter(
    (id) => id !== a.ownerId,
  )
  a.plant!.used[6] = 200
  const show = (mix: Record<string, number>, size = 10) => {
    a.plant!.origins = {
      stock: products.map(() => 0),
      mix: products.map(() => mix),
    }
    return renderToStaticMarkup(
      <PageSize.Provider value={size}>
        <Origins
          world={w}
          bases={[a]}
          place="A国"
          item={6}
          pick={() => {}}
          nation={a.ownerId}
        />
      </PageSize.Provider>,
    )
  }
  const own = /<tr class="producerOwn".*?<\/tr>/
  const mixed = show({ [first]: 0.5, [a.ownerId]: 0.3, [second]: 0.1, '': 0.1 })
  expect(mixed).toContain('conic-gradient')
  expect(mixed.indexOf(w.factions[first].name)).toBeLessThan(
    mixed.indexOf('30.0%'),
  )
  expect(mixed.match(own)![0]).toMatch(/<td>2<\/td>.*<td>60<\/td>/)
  expect(mixed).toContain('産地の記録なし')
  expect(mixed.match(own)![0]).not.toContain('直接')
  expect(mixed).toContain('直接')
  // The country it was bought from, when that is not the producer.
  const resold = show({ [first]: 0.2, [first + '>' + second]: 0.6 })
  expect(resold).toContain(w.factions[second].name + '</span><b>75.0%</b>')
  // Still listed on another page, or when everything was imported.
  expect(show({ [first]: 0.7, [a.ownerId]: 0.3 }, 1).match(own)![0]).toContain(
    '<td>2</td>',
  )
  const imported = show({ [first]: 1 })
  expect(imported.match(own)![0]).toContain('<td>―</td>')
  expect(imported).not.toContain('<td style')
  a.plant!.used[6] = 0
  expect(show({ [first]: 1 })).toContain('消費がありません')
})
