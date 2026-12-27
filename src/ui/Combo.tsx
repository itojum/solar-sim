import {
  Fragment,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { comboItems, searchCombo, type Item } from './comboSearch'
import './combo.css'

type Props = {
  children: ReactNode
  value?: string | number
  onChange: (event: {
    target: { value: string }
    currentTarget: { value: string }
  }) => void
  disabled?: boolean
  id?: string
  title?: string
  placeholder?: string
  className?: string
  style?: CSSProperties
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
  searchLimit?: number
  inline?: boolean
  // Shown while closed when the choice itself is already on screen.
  closedLabel?: string
  icon?: (value: string) => ReactNode
}

function positionList(input: HTMLInputElement, popup: HTMLDivElement) {
  const b = input.getBoundingClientRect()
  const h = document.documentElement.clientHeight
  const w = document.documentElement.clientWidth
  const below = h - b.bottom - 12,
    above = b.top - 12
  const up = below < Math.min(264, popup.scrollHeight) && above > below
  const width = Math.min(w - 16, Math.max(288, b.width))
  Object.assign(popup.style, {
    left: Math.max(8, Math.min(w - width - 8, b.left)) + 'px',
    width: width + 'px',
    top: up ? 'auto' : b.bottom + 4 + 'px',
    bottom: up ? h - b.top + 4 + 'px' : 'auto',
    maxHeight: Math.max(48, Math.min(332, up ? above : below)) + 'px',
  })
}

export function Combo({
  children,
  value,
  onChange,
  disabled = false,
  id,
  title,
  placeholder = '入力して検索',
  className = '',
  style,
  searchLimit,
  inline = false,
  icon,
  closedLabel,
  ...aria
}: Props) {
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const [expanded, setExpanded] = useState(false)
  const open = !disabled && (expanded || inline)
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState<string>()
  const items = useMemo(() => comboItems(children), [children])
  const selected =
    items.find((x) => x.value === String(value)) ??
    (!inline && !searchLimit ? items[0] : undefined)
  const awaitingInput = searchLimit != null && !query.trim()
  const matches = open && !awaitingInput ? searchCombo(items, query) : []
  const narrow = searchLimit != null && matches.length > searchLimit
  const visible = narrow ? [] : matches
  const enabled = visible.filter((x) => !x.disabled)
  const active =
    enabled.find(
      (x) => x.value === (cursor ?? (!query ? selected?.value : undefined)),
    ) ?? enabled[0]
  const activeIndex = active ? visible.indexOf(active) : -1
  const show = () => {
    if (disabled || open) return
    setQuery('')
    setCursor(undefined)
    setExpanded(true)
  }
  function close() {
    composing.current = false
    setExpanded(false)
    setQuery('')
    setCursor(undefined)
  }
  function choose(option: Item) {
    if (disabled || option.disabled) return
    const target = { value: option.value }
    close()
    if (!inline) input.current?.blur()
    onChange({ target, currentTarget: target })
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) {
      e.stopPropagation()
      return
    }
    if (e.key === 'Escape' && open && !inline) {
      e.preventDefault()
      e.stopPropagation()
      close()
      input.current?.blur()
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (!open) show()
      else if (active) choose(active)
      return
    }
    if (e.altKey && e.key === 'ArrowUp' && !inline) {
      e.preventDefault()
      close()
      return
    }
    const page = e.key === 'PageUp' || e.key === 'PageDown'
    const endpoint = !query && (e.key === 'Home' || e.key === 'End')
    if (!endpoint && !page && e.key !== 'ArrowDown' && e.key !== 'ArrowUp')
      return
    e.preventDefault()
    if (!open) {
      show()
      return
    }
    if (!active) return
    const step = page ? 7 : 1
    const next = endpoint
      ? e.key === 'Home'
        ? 0
        : enabled.length - 1
      : enabled.indexOf(active) + (e.key.endsWith('Up') ? -step : step)
    setCursor(enabled[Math.max(0, Math.min(enabled.length - 1, next))].value)
  }
  useLayoutEffect(() => {
    if (!open || inline) return
    const field = input.current!,
      list = popup.current!
    function place(e?: Event) {
      if (e?.target === list) return
      positionList(field, list)
    }
    function outside(e: PointerEvent) {
      const target = e.target as Node
      if (!field.parentElement?.contains(target) && !list.contains(target))
        close()
    }
    place()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => place())
    observer?.observe(field)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    document.addEventListener('pointerdown', outside, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [open, inline])
  useLayoutEffect(() => {
    const list = popup.current
    if (!open || !list) return
    const item = list.querySelector<HTMLElement>('[data-active]')
    if (!item) return
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
    else if (
      item.offsetTop + item.offsetHeight >
      list.scrollTop + list.clientHeight
    )
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight
  }, [open, activeIndex, query])

  const list = open && (
    <div
      ref={popup}
      className={'comboList' + (inline ? ' comboInlineList' : '')}
      id={listId}
      role="listbox"
      aria-label={aria['aria-label'] ?? title ?? '候補'}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {!visible.length && (
        <div className="comboEmpty" role="status">
          {awaitingInput
            ? '国名を入力してください'
            : narrow
              ? '国名をさらに絞り込んでください'
              : '候補がありません'}
        </div>
      )}
      {visible.map((item, i) => (
        <Fragment key={item.value}>
          {item.group && item.group !== visible[i - 1]?.group && (
            <div className="comboGroup" role="presentation">
              {item.group}
            </div>
          )}
          <div
            role="option"
            id={listId + '-' + i}
            aria-selected={item === selected}
            aria-disabled={item.disabled || undefined}
            data-active={item === active ? '' : undefined}
            onClick={() => choose(item)}
          >
            {icon?.(item.value)}
            <span>{item.label}</span>
            {item === selected && <Check size={15} aria-hidden="true" />}
          </div>
        </Fragment>
      ))}
    </div>
  )
  return (
    <span
      className={[
        'combo',
        className,
        inline ? 'comboInline' : '',
        open ? 'comboOpen' : '',
      ]
        .join(' ')
        .trim()}
      style={style}
    >
      {!inline && (
        // Let the actual selected label determine the field's size. A
        // single-line input cannot wrap, so draw its closed value separately.
        <span aria-hidden="true" className="comboSizer">
          {(open ? '' : closedLabel) || selected?.label || placeholder}
        </span>
      )}
      <input
        ref={input}
        id={id}
        type="text"
        size={1}
        role="combobox"
        {...aria}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          activeIndex < 0 ? undefined : listId + '-' + activeIndex
        }
        aria-haspopup="listbox"
        title={title ?? selected?.label}
        spellCheck={false}
        autoComplete="off"
        autoFocus={inline}
        disabled={disabled}
        placeholder={placeholder}
        value={open ? query : (closedLabel ?? selected?.label ?? '')}
        onFocus={show}
        onClick={show}
        onBlur={() => {
          if (!inline) close()
        }}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={() => {
          composing.current = false
        }}
        onChange={(e) => {
          setExpanded(true)
          setQuery(e.target.value)
          setCursor(undefined)
        }}
        onKeyDown={key}
      />
      {inline ? (
        <Search className="comboArrow" size={16} aria-hidden="true" />
      ) : (
        <span
          className="comboArrow"
          aria-hidden="true"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault()
            if (open) {
              close()
              input.current?.blur()
            } else {
              input.current?.focus()
              show()
            }
          }}
        >
          <ChevronDown size={17} />
        </span>
      )}
      {inline
        ? list
        : open && typeof document !== 'undefined'
          ? createPortal(list, document.body)
          : null}
    </span>
  )
}
