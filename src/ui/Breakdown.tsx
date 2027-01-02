import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { Accounts } from '../sim/accounts'
import type { Base } from '../sim/types'
import { creditAmount } from './credits'
type Item = [string, string, string]
export function Breakdown({
  label,
  children,
  rows,
}: {
  label: string
  children: ReactNode
  rows: Item[]
}) {
  const [pinned, pin] = useState(false)
  const [hover, show] = useState(false)
  const [active, select] = useState(0)
  const open = pinned || hover
  const id = useId()
  const ref = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const box = panel.current,
        anchor = ref.current
      if (!box || !anchor) return
      const r = anchor.getBoundingClientRect()
      box.style.left =
        Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + 'px'
      box.style.top =
        Math.max(
          8,
          r.bottom + box.offsetHeight < innerHeight
            ? r.bottom
            : r.top - box.offsetHeight,
        ) + 'px'
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, true)
    return () => {
      removeEventListener('resize', place)
      removeEventListener('scroll', place, true)
    }
  }, [open, active])
  useEffect(() => {
    if (!open) return
    function close() {
      show(false)
      pin(false)
    }
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  return (
    <span
      className="drill"
      ref={ref}
      onMouseEnter={() => show(true)}
      onMouseLeave={() => show(false)}
      onFocus={() => show(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false)
      }}
    >
      <button
        type="button"
        aria-label={label + 'の内訳'}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-pressed={pinned}
        onClick={() => {
          pin(!pinned)
          show(false)
        }}
      >
        {children}
      </button>
      {open && (
        <span
          ref={panel}
          className="drillBox"
          id={id}
          role="group"
          aria-label={label}
        >
          <strong>
            {label}
            {pinned ? ' ・ 固定中' : ''}
          </strong>
          {rows.map(([name, value], i) => (
            <button
              key={name}
              onMouseEnter={() => select(i)}
              onFocus={() => select(i)}
              onClick={() => select(i)}
              aria-pressed={i === active}
            >
              {name}
              <b>{value}</b>
            </button>
          ))}
          <span className="drillCause">{rows[active]?.[2]}</span>
        </span>
      )}
    </span>
  )
}

export function GdpValue({
  a,
  rate,
  bases,
  children,
}: {
  a: Accounts
  rate: number
  bases: Base[]
  children: ReactNode
}) {
  const amount = (v: number) => creditAmount(v * rate) + ' Cr'
  const biggest = (key: 'gross' | 'intermediate') => {
    const top = bases.reduce<Base | undefined>(
      (best, b) =>
        (b.accounts?.[key] ?? 0) > (best?.accounts?.[key] ?? 0) ? b : best,
      undefined,
    )
    return top?.accounts
      ? '　最大の拠点は' + top.name + '（' + amount(top.accounts[key]) + '）'
      : ''
  }
  return (
    <Breakdown
      label="名目GDP＝総産出−中間投入"
      rows={[
        [
          '総産出',
          amount(a.gross),
          '財とサービスの産出額。' + biggest('gross'),
        ],
        [
          '中間投入',
          amount(a.intermediate),
          '生産のために消費した原材料などの費用。' + biggest('intermediate'),
        ],
        [
          '付加価値',
          amount(a.gdp),
          '年換算 ' + (a.gdp * rate).toLocaleString('ja-JP') + ' Cr',
        ],
      ]}
    >
      {children}
    </Breakdown>
  )
}
