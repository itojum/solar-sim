import { expect, it } from 'vitest'
import { packTrade } from './tradeRows'

it('packs a closed trade table in ledger order without filling missing items', () => {
  const table = { b: { 21: 0.1, 5: 0.2 }, a: {}, c: { 5: 0 } }
  const t = packTrade(table)
  expect(t.partners).toEqual(['b', 'a', 'c'])
  // 品目は元の表のキーと同じ昇順。数量0の記録は残し、記録のない品目は作らない。
  expect(t.ends).toEqual([2, 2, 3])
  expect(t.items).toEqual([5, 21, 5])
  expect(t.values).toEqual([0.2, 0.1, 0])
  expect(packTrade(table)).toBe(t)
  // 保存から復帰した表は別物として詰め直すが、相手国の行番号は変わらない。
  const loaded = packTrade(JSON.parse(JSON.stringify(table)))
  expect(loaded).not.toBe(t)
  expect(loaded).toEqual(t)
})
