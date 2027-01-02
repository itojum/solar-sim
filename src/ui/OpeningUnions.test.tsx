import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { OpeningUnions } from './OpeningUnions'

it('外交資料で複数加盟と加盟候補を区別する', () => {
  const japan = renderToStaticMarkup(<OpeningUnions country="jp" />)
  expect(japan).toContain('国際連合')
  expect(japan).toContain('RCEP')
  expect(japan).toContain('CPTPP')
  const turkey = renderToStaticMarkup(<OpeningUnions country="tr" />)
  expect(turkey).toContain('未加盟')
  expect(turkey).not.toContain('共通対外税率')
  expect(renderToStaticMarkup(<OpeningUnions country="unknown" />)).toBe('')
})
