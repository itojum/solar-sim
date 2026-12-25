import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Combo } from './Combo'
import { comboItems, searchCombo } from './comboSearch'

const options = (
  <>
    <option value="">すべて</option>
    <optgroup label="惑星">
      <option value="earth">地球</option>
      <option value="mars">火星</option>
    </optgroup>
    <option value="phobos" data-search="火星">
      フォボス
    </option>
    <option value={4}>推進 Lv. {4}</option>
    <option>水</option>
    <optgroup disabled label="移動不可">
      <option value="sun">太陽</option>
    </optgroup>
    <option hidden>非表示</option>
  </>
)
const items = comboItems(options)
it('matches Japanese readings, fullwidth Latin, halfwidth kana and combinations', () => {
  const match = (word: string) => searchCombo(items, word).map((v) => v.value)
  expect(match('チキュウ')).toEqual(['earth'])
  expect(match('ＭＡＲＳ')).toEqual(['mars'])
  expect(match('ﾌｫﾎﾞｽ')).toEqual(['phobos'])
  expect(match('火星　ふぉ')).toEqual(['phobos'])
  expect(match('惑星')).toEqual(['earth', 'mars'])
  expect(match('推進 lv.４')).toEqual(['4'])
  expect(match('地球 外')).toEqual([])
})
it('preserves option semantics and implicit values', () => {
  expect(items[0].value).toBe('')
  expect(items.at(-1)).toMatchObject({ value: 'sun', disabled: true })
  expect(items.find((x) => x.label === '水')?.value).toBe('水')
  expect(searchCombo(items, '   ')).toBe(items)
})
it('renders the selected label during server rendering without a portal', () => {
  const html = renderToStaticMarkup(
    <Combo value={4} aria-label="推進レベル" onChange={() => {}} disabled>
      {options}
    </Combo>,
  )
  expect(html).toContain('role="combobox"')
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('value="推進 Lv. 4"')
  expect(html).toContain('aria-label="推進レベル"')
  expect(html).toContain('disabled=""')
  expect(html).not.toContain('role="listbox"')
})
it('opens an accessible inline popup with an active, enabled option and disabled alternatives', () => {
  const html = renderToStaticMarkup(
    <Combo inline value="earth" onChange={() => {}}>
      {options}
    </Combo>,
  )
  const control = html.match(/aria-controls="([^"]+)"/)?.[1]
  expect(control).toBeTruthy()
  expect(html).toContain('id="' + control + '" role="listbox"')
  expect(html).toContain('aria-activedescendant="' + control + '-1"')
  expect(html).toContain('aria-selected="true"')
  expect(html).toContain('aria-disabled="true"')
  expect(html).not.toContain('非表示')
})

it('lays out the entire selected label without duplicating the whole option list', () => {
  const long = 'エンケラドゥス ／ アルカディア自治共和国第一開拓基地'
  const html = renderToStaticMarkup(
    <Combo value="base" onChange={() => {}}>
      <option value="base">{long}</option>
      <option value="second">選択していない別の基地</option>
    </Combo>,
  )
  expect(html).toContain('class="comboSizer">' + long + '</span>')
  expect(html).toContain('value="' + long + '"')
  expect(html).not.toContain('選択していない別の基地')
})
