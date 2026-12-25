import { Children, Fragment, isValidElement, type ReactNode } from 'react'
type ChildProps = {
  value?: string | number
  children?: ReactNode
  label?: string
  disabled?: boolean
  hidden?: boolean
  'data-search'?: string
}
export type Item = {
  value: string
  label: string
  disabled: boolean
  group: string
  words: string
}
const readings: Record<string, string> = {
  sun: 'たいよう',
  mercury: 'すいせい',
  venus: 'きんせい',
  earth: 'ちきゅう',
  moon: 'つき げつ',
  mars: 'かせい',
  jupiter: 'もくせい',
  saturn: 'どせい',
  uranus: 'てんのうせい',
  neptune: 'かいおうせい',
  vesta: 'べすた',
  psyche: 'ぷしけ',
  eros: 'えろす',
  pluto: 'めいおうせい',
}
// Width, case and kana should not depend on the active Japanese input method.
function foldSearch(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .trim()
}
function labelText(children: ReactNode): string {
  return Children.toArray(children)
    .map((c) =>
      isValidElement<ChildProps>(c) ? labelText(c.props.children) : String(c),
    )
    .join('')
}

export function comboItems(children: ReactNode) {
  const list: Item[] = []
  function visit(nodes: ReactNode, group = '', disabled = false) {
    Children.forEach(nodes, (c) => {
      if (!isValidElement<ChildProps>(c) || c.props.hidden) return
      const p = c.props
      if (c.type === Fragment || c.type === 'optgroup') {
        visit(p.children, p.label ?? group, disabled || !!p.disabled)
        return
      }
      if (c.type !== 'option') return
      const label = p.label ?? labelText(p.children)
      const value = String(p.value ?? label)
      const words = foldSearch(
        [label, value, readings[value], group, p['data-search']].join(' '),
      )
      list.push({
        label,
        value,
        group,
        disabled: disabled || !!p.disabled,
        words,
      })
    })
  }
  visit(children)
  return list
}

export function searchCombo(items: Item[], query: string) {
  const term = foldSearch(query)
  if (!term) return items
  const parts = term.split(/\s+/)
  return items.filter((x) =>
    parts.every(
      (part) =>
        x.words.includes(part) || x.words.replace(/\s/g, '').includes(part),
    ),
  )
}
