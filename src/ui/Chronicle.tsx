import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'
import type { HistoryEvent, World } from '../sim/types'
import {
  eventText,
  routineOperation,
  summary,
  timeline,
  type Batch,
} from '../worker/history'
import { Combo } from './Combo'
import { Pager } from './Pages'
import { date, events, EventLine, names, planets } from './common'
import './history.css'

type Jump = { jump: (e: HistoryEvent) => void }
const size = 12

export function HistoryDialog({
  title,
  entries,
  jump,
  close,
}: Jump & { title: string; entries: HistoryEvent[]; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(0)
  useEffect(() => {
    const modal = ref.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  return createPortal(
    <dialog
      className="historyDialog an"
      ref={ref}
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <header>
        <strong>{title}</strong>
        <span>{entries.length.toLocaleString()}件</span>
        <button aria-label="記録を閉じる" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div ref={scroll}>
        {entries.slice(page * size, (page + 1) * size).map((e, i) => (
          <EventLine
            key={i}
            e={e}
            jump={(event) => {
              close()
              jump(event)
            }}
          />
        ))}
      </div>
      <Pager
        label={title}
        page={page}
        size={size}
        count={entries.length}
        move={(n) => {
          scroll.current?.scrollTo(0, 0)
          setPage(n)
        }}
      />
    </dialog>,
    document.body,
  )
}

function BatchRows({ groups, jump }: Jump & { groups: Batch[] }) {
  const [selected, select] = useState<Batch>()
  return (
    <>
      {groups.map((batch, i) =>
        batch.entries.length === 1 ? (
          <EventLine key={i} e={batch.entries[0]} jump={jump} />
        ) : (
          <EventLine
            key={i}
            e={batch.entries[0]}
            label={summary(batch)}
            jump={() => select(batch)}
          />
        ),
      )}
      {selected && (
        <HistoryDialog
          title={selected.title}
          entries={selected.entries}
          jump={jump}
          close={() => select(undefined)}
        />
      )}
    </>
  )
}

export function RecentChronicle({
  entries,
  kind,
  jump,
}: Jump & { entries: HistoryEvent[]; kind: string }) {
  const groups = useMemo(
    () => timeline(entries, kind, true).slice(0, 100),
    [entries, kind],
  )
  return groups.length ? (
    <BatchRows groups={groups} jump={jump} />
  ) : (
    <p>該当する出来事はまだありません。</p>
  )
}

export function Chronicle({
  w,
  jump,
  actor,
  location,
}: { w: World; actor?: string; location?: string } & Jump) {
  const [kind, setKind] = useState('')
  const [showRoutine, setShowRoutine] = useState(false)
  const [body, setBody] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [compact, setCompact] = useState(true)
  const needle = query.trim()
  const visible = useMemo(
    () =>
      !actor && !location && !body && !needle
        ? w.chronicle
        : w.chronicle.filter(
            (e) =>
              (!actor || e.actors.includes(actor)) &&
              (!location || e.bodyId === location) &&
              (!body || e.bodyId === body) &&
              (!needle ||
                e.text.includes(needle) ||
                eventText(e.text).includes(needle) ||
                date(e.day).includes(needle)),
          ),
    [w.chronicle, needle, body, actor, location],
  )
  const overview = !kind && !needle && visible.length > 10
  const highlights = useMemo(
    () => (overview ? visible.filter((e) => !routineOperation(e)) : visible),
    [visible, overview],
  )
  const hidden = visible.length - highlights.length
  const entries = showRoutine || !highlights.length ? visible : highlights
  const groups = useMemo(
    () => timeline(entries, kind, compact),
    [entries, kind, compact],
  )
  const count = useMemo(
    () => groups.reduce((sum, g) => sum + g.entries.length, 0),
    [groups],
  )
  // A handful of entries needs no filters.
  const few = !kind && !body && !needle && visible.length <= 10
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(groups.length / size) - 1),
  )

  return (
    <>
      {!few && (
        <div className="an-tools">
          <Combo
            aria-label="出来事の種類"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value)
              setPage(0)
            }}
          >
            <option value="">すべての出来事</option>
            <option value="important">重要</option>
            <option value="conflict">戦争・講和</option>
            <option value="sovereignty">独立・主権</option>
            <option value="settlement">開拓の成否</option>
            <option value="treaty">貿易協定</option>
            <option value="economic">経済警戒・財政危機</option>
            {Object.entries(events).map(([id, [name]]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Combo>
          {!location && (
            <Combo
              aria-label="天体"
              value={body}
              onChange={(e) => {
                setBody(e.target.value)
                setPage(0)
              }}
            >
              <option value="">すべての天体</option>
              {planets.map((id) => (
                <option key={id} value={id}>
                  {names[id]}
                </option>
              ))}
            </Combo>
          )}
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="年表を検索"
              placeholder="内容・日付を検索"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(0)
              }}
            />
          </label>
          <div className="an-switch" aria-label="記録のまとめ方">
            {['年ごとに集約', '1件ずつ'].map((label, i) => (
              <button
                key={label}
                aria-pressed={compact === (i === 0)}
                onClick={() => {
                  setCompact(i === 0)
                  setPage(0)
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <span>
            出来事 {count.toLocaleString()}件
            {groups.length < count
              ? 'を' + groups.length.toLocaleString() + '行にまとめて表示'
              : ''}
          </span>
          <Pager
            label="年表"
            page={current}
            size={size}
            count={groups.length}
            move={setPage}
          />
        </div>
      )}
      {hidden > 0 && highlights.length > 0 && (
        <label className="an-note">
          <input
            type="checkbox"
            checked={showRoutine}
            onChange={(e) => {
              setShowRoutine(e.target.checked)
              setPage(0)
            }}
          />
          施設の閉鎖・再開と船の回航（{hidden.toLocaleString()}件）も表示
        </label>
      )}
      {compact && kind === 'important' && (
        <p className="an-note">
          戦争・独立・開拓を優先表示します。日付順で見るには「1件ずつ」を選んでください。
        </p>
      )}
      {!groups.length && (
        <p className="an-empty">条件に一致する出来事がありません。</p>
      )}
      <div className="journalList">
        <BatchRows
          jump={jump}
          groups={groups.slice(current * size, (current + 1) * size)}
        />
      </div>
    </>
  )
}
