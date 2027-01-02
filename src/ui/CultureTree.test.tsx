import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CultureTree } from './CultureTree'

it('居住者を一度だけ数え、文化ごとに直接所属と子文化を含む人数を表示する', () => {
  const html = renderToStaticMarkup(
    <CultureTree
      sites={[
        { american: 70, british: 10 },
        { american: 5, european: 10, unrecorded: 5 },
      ]}
    />,
  )
  const rows = html.split('</tr>').map((r) => r.replace(/<[^>]+>/g, ' '))
  expect(html).toContain('100人')
  expect(rows[1]).toMatch(/ヨーロッパ\s+10\s+10%\s+95/)
  expect(rows[2]).toMatch(/イギリス\s+10\s+10%\s+85/)
  expect(rows[3]).toMatch(/アメリカ\s+75\s+75%\s+75/)
  expect(rows[4]).toMatch(/出自未記録\s+5\s+5%\s+5/)
  expect(html).not.toContain('ドイツ')
})
it('空の台帳では系譜を非表示にする', () => {
  expect(renderToStaticMarkup(<CultureTree sites={[{}]} />)).toBe('')
})

it('新しく成立した文化とその親を表示する', () => {
  const html = renderToStaticMarkup(
    <CultureTree
      sites={[{ 'local-0': 10 }]}
      derived={[
        {
          id: 'local-0',
          name: '丘陵系',
          reason: 'branch',
          parent: 'american',
          distance: 5,
          origin: 'b',
          day: 10,
          sources: { american: 1000 },
        },
      ]}
    />,
  )
  expect(html).toContain('丘陵系')
  expect(html).toContain('親まで5')
  expect(html).toContain('アメリカ')
})
