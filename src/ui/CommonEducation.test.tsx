import { baseline } from '../sim/core'
import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { World } from '../sim/types'
import { Intervention } from './Dialogs'

it('25か国に限り対象国の共通教育の開始・停止を選べる', () => {
  const w = {
    factions: { f: { name: 'テスト国', tech: baseline() } },
  } as unknown as World
  const render = () =>
    renderToStaticMarkup(
      <Intervention w={w} initial="b0" faction="f" apply={() => {}} />,
    )
  expect(render()).not.toContain('共通教育')
  w.scenario = 'countries'
  expect(render()).toContain('共通教育を開始')
  expect(render()).toContain('自律導入を拒否')
  w.educationOptOut = { f: true }
  expect(render()).toContain('国の判断に戻す')
  delete w.educationOptOut
  w.commonEducation = { f: { started: 0 } }
  expect(render()).toContain('共通教育を停止')
  expect(render()).toContain('共通教育を実施中')
})
