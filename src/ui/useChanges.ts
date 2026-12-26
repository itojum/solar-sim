import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

const figures = '.an b, .an strong, .an td, .an dd'
const read = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>(figures)).map(
    (el) => [el, el.textContent] as const,
  )
const numeral = /\d/
// Switching the period redraws the same page with other figures. Mark the
// ones that moved for a moment, so the reader need not remember the old ones.
export function useChanges(root: RefObject<HTMLElement | null>, key: unknown) {
  const before = useRef<Map<HTMLElement, string | null>>(undefined)
  const [announce, say] = useState('')
  const remember = () => {
    before.current = root.current ? new Map(read(root.current)) : undefined
  }
  useLayoutEffect(() => {
    const old = before.current
    before.current = undefined
    if (!old || !root.current) return
    const changed: HTMLElement[] = []
    for (const [el, text] of read(root.current)) {
      const prior = old.get(el)
      if (prior == null || prior === text || !numeral.test(text ?? '')) continue
      if (changed.some((outer) => outer.contains(el))) continue
      changed.push(el)
      el.classList.add('valueChanged')
    }
    say(
      changed.length
        ? changed.length + '個の数値が変わりました'
        : '表示中の数値に変化はありません',
    )
    const timer = setTimeout(() => {
      for (const el of changed) el.classList.remove('valueChanged')
      say('')
    }, 2600)
    return () => {
      clearTimeout(timer)
      for (const el of changed) el.classList.remove('valueChanged')
    }
  }, [root, key])
  return { announce, remember }
}
