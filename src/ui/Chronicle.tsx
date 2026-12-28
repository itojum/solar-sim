import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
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
import { cityIndex } from '../worker/cityHistory'
import { Pager, usePages } from './Pages'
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

type ChronicleProps = { w: World; actor?: string; location?: string } & Jump

export function Chronicle(props: ChronicleProps) {
  const { actor, location, w } = props
  const [city, setCity] = useState('')
  if (location || (actor && !w.bases[actor])) return <Journal {...props} />
  const base = actor || Object.keys(w.bases)[0]
  if (city && w.bases[city])
    return <CityHistory w={w} id={city} select={setCity} jump={props.jump} />
  return (
    <>
      {base && (
        <div className="an-tools">
          <button className="an-action" onClick={() => setCity(base)}>
            都市史を試す
          </button>
        </div>
      )}
      <Journal {...props} />
    </>
  )
}

export function CityHistory({
  w,
  id,
  select,
  jump,
}: { w: World; id: string; select: (id: string) => void } & Jump) {
  const browse = useMemo(() => cityIndex(w), [w])
  const { periods, openings, uncertain, evacuated } = useMemo(
    () => browse(id),
    [browse, id],
  )
  const [query, setQuery] = useState('')
  const [original, setOriginal] = useState<HistoryEvent>()
  const needle = query.trim()
  const list = periods.flatMap(({ label, start, end, rows }) =>
    rows.map((row) => ({
      ...row,
      title: label + ' ・ ' + date(start) + (end ? ' 〜 ' + date(end) : ' 〜'),
    })),
  )
  const all = list.concat(
    uncertain.map((row) => ({
      ...row,
      title: '未確定 ・ IDを確認できない同名の記録',
    })),
  )
  const matches = needle
    ? all.filter(
        ({ event, subject, title }) =>
          event.text.includes(needle) ||
          subject.includes(needle) ||
          title.includes(needle) ||
          date(event.day).includes(needle),
      )
    : all
  const { rows, pager } = usePages(matches, '都市史', id + '|' + query)
  return (
    <>
      <div className="an-tools">
        <button className="an-action" onClick={() => select('')}>
          年表に戻る
        </button>
        <Combo
          aria-label="都市史の拠点"
          value={id}
          onChange={(e) => {
            select(e.target.value)
            setQuery('')
          }}
        >
          {Object.values(w.bases).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}（{names[b.bodyId]}・{b.id}）
            </option>
          ))}
        </Combo>
        <label>
          <Search size={16} />
          <input
            type="search"
            value={query}
            aria-label="都市史を検索"
            placeholder="種類・原文・日付"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {pager}
      </div>
      <div className="an-tools">
        <strong>都市史　{w.bases[id].name}</strong>
        <span>建設・再入植 {openings}回</span>
        <span>放棄 {periods.filter((p) => p.end != null).length}回</span>
        <span>
          避難乗船{' '}
          {evacuated == null
            ? '未集計'
            : '延べ' +
              evacuated.toLocaleString('ja-JP') +
              '人（' +
              date(w.movementHistory!.since) +
              '以降）'}
        </span>
        <span>未確定 {uncertain.length}件</span>
      </div>
      <p className="an-note">
        全期間の集計。記録順に表示し、因果関係は推定しません。行を選ぶと原文が開きます。
      </p>
      {!rows.length && <p className="an-empty">該当する記録がありません。</p>}
      <div className="journalList">
        {rows.map(({ event, subject, title }, i) => (
          <Fragment key={i}>
            {rows[i - 1]?.title !== title && <h4>{title}</h4>}
            <EventLine
              e={event}
              label={subject + '　' + eventText(event.text)}
              jump={setOriginal}
            />
          </Fragment>
        ))}
      </div>
      {original && (
        <HistoryDialog
          title="年表の原文"
          entries={[original]}
          jump={jump}
          close={() => setOriginal(undefined)}
        />
      )}
    </>
  )
}

function Journal({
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
