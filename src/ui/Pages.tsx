import { createContext, useContext, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import './pages.css'

// Every table that can reach ten rows is split here, so no list has to be
// scrolled inside the page. A change of `key` (sorting, filters, subject)
// returns to the first page.
export const pageSize = 10
export const PageSize = createContext(pageSize)

export function Pager({
  label,
  page,
  count,
  size = pageSize,
  move,
}: {
  label: string
  page: number
  count: number
  size?: number
  move: (page: number) => void
}) {
  if (count <= size) return null
  const last = Math.ceil(count / size) - 1
  return (
    <div className="pager" role="group" aria-label={label + 'のページ'}>
      <button
        type="button"
        aria-label={label + 'の前のページ'}
        disabled={page === 0}
        onClick={() => move(page - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span aria-live="polite">
        <b>
          {page * size + 1}–{Math.min(count, (page + 1) * size)}
        </b>{' '}
        / {count.toLocaleString('ja-JP')}件
      </span>
      <button
        type="button"
        aria-label={label + 'の次のページ'}
        disabled={page === last}
        onClick={() => move(page + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}

export function usePages<T>(
  rows: readonly T[],
  label: string,
  key: unknown = '',
  limit = Infinity,
) {
  const size = Math.min(useContext(PageSize), limit)
  const [state, set] = useState({ key, page: 0 })
  const last = Math.max(0, Math.ceil(rows.length / size) - 1)
  const page = state.key === key ? Math.min(state.page, last) : 0
  return {
    page,
    size,
    rows: rows.slice(page * size, (page + 1) * size),
    pager: (
      <Pager
        label={label}
        page={page}
        size={size}
        count={rows.length}
        move={(next) => set({ key, page: next })}
      />
    ),
  }
}
