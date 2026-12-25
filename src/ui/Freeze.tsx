import { useRef, type ReactNode } from 'react'

/** 全画面に隠れた部分の更新を止める。同じ要素を返すとReactは配下を再計算
 * せず、地図の再描画も起きない。`when` が真になった最初の1回だけは反映し、
 * 停止の指示（`paused` など）を配下に届ける。偽に戻ると最新の内容になる。 */
export function Freeze({
  when,
  children,
}: {
  when: boolean
  children: ReactNode
}) {
  const shown = useRef(children)
  const settled = useRef(false)
  if (!settled.current || !when) shown.current = children
  settled.current = when
  return shown.current
}
