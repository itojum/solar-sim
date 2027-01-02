import { useMemo, useState } from 'react'
import { START_DAY, bodyNames } from '../sim/core'
import { calendarYear } from '../sim/movementHistory'
import type { World } from '../sim/types'
import { movementReport, type MovementScope } from '../worker/movements'
import { date } from './common'
import { Combo } from './Combo'
import { usePages } from './Pages'

const count = (n: number) => n.toLocaleString('ja-JP')
export function MovementReport({
  w,
  scope,
  id,
  years,
}: {
  w: World
  scope: MovementScope
  id: string
  years: number
}) {
  const lastYear = calendarYear(w.day) - 1
  const [start, setStart] = useState(0),
    [end, setEnd] = useState(0),
    [mode, setMode] = useState(''),
    [host, setHost] = useState('')
  const first =
    start ||
    (years
      ? Math.max(calendarYear(START_DAY), lastYear - years + 1)
      : calendarYear(START_DAY))
  const last = Math.max(first, end || lastYear)
  const choices = Array.from(
    { length: lastYear - calendarYear(START_DAY) + 1 },
    (_, i) => lastYear - i,
  )
  const { ground, space, ships, routes } = useMemo(
    () => movementReport(w, scope, id, first, last),
    [w, scope, id, first, last],
  )
  const list = routes.filter(
    (r) =>
      (!mode || (mode === '地上') === (r.mode === '地上')) &&
      (!host || r.host === host),
  )
  const { rows, pager } = usePages(
    list,
    '移住経路',
    [first, last, mode, host].join('|'),
  )
  if (!choices.length)
    return <p className="an-note">移住統計は翌年から表示します。</p>
  const h = w.movementHistory
  const nation = (key: string) => w.factions[key]?.name ?? (key || '不明')
  const legacy = !h || h.since > START_DAY
  const statuses = ['到着', '帰還', '遭難', '航行中'] as const
  return (
    <section>
      <div className="an-tools">
        <strong>移住統計</strong>
        <Combo
          aria-label="移住集計の開始年"
          value={start}
          onChange={(e) => setStart(Number(e.target.value))}
        >
          <option value={0}>グラフ開始年</option>
          {choices.map((y) => (
            <option key={y} value={y} disabled={!!end && y > end}>
              {y}年から
            </option>
          ))}
        </Combo>
        <Combo
          aria-label="移住集計の終了年"
          value={end}
          onChange={(e) => setEnd(Number(e.target.value))}
        >
          <option value={0}>前年まで</option>
          {choices.map((y) => (
            <option key={y} value={y} disabled={y < first}>
              {y}年まで
            </option>
          ))}
        </Combo>
        <span>
          {first}年〜{last}年末 ・ 延べ人数
        </span>
      </div>
      {legacy && (
        <p className="an-note">
          {h
            ? date(h.since) +
              '以前の移住は未集計です。旧保存からの乗船者は下船時の転入だけを含みます。'
            : 'この保存の移住は未集計です。'}
        </p>
      )}
      {h && calendarYear(h.since) <= last && (
        <>
          <div className="an-stocks">
            {(
              [
                ['地上移住', ground],
                ['宇宙船', space],
              ] as const
            ).map(([name, f]) => (
              <div key={name}>
                <span>{name}の純移動</span>
                <b>{count(f.incoming - f.outgoing)}人</b>転入{' '}
                {count(f.incoming)} ・ 転出 {count(f.outgoing)}
              </div>
            ))}
          </div>
          <h3>範囲内から期間中に乗船した人 ・ {count(ships.trips)}便</h3>
          <div className="an-stocks">
            <div>
              <span>延べ乗船</span>
              <b>{count(ships.people)}人</b>
            </div>
            {statuses.map((k) => (
              <div key={k}>
                <span>{k === '航行中' ? '期末航行中' : k}</span>
                <b>{count(ships[k])}人</b>
              </div>
            ))}
          </div>
          <p className="an-note">
            転出は乗船時、転入は下船時。帰還も転入に含みます。宇宙船には入植・避難・地球軌道への移住・基地の交代を含み、観光は除きます。遭難には着陸失敗、航行中には出航待ちを含みます。
          </p>
          <div className="an-tools">
            <strong>発着経路</strong>
            <Combo
              aria-label="移住手段"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              {['', '地上', '宇宙船'].map((k) => (
                <option key={k} value={k}>
                  {k || '全手段'}
                </option>
              ))}
            </Combo>
            <Combo
              aria-label="受入国"
              value={host}
              onChange={(e) => setHost(e.target.value)}
            >
              <option value="">すべての受入国</option>
              {Object.values(w.factions).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Combo>
          </div>
          {rows.length ? (
            <div className="an-scroll freightLog">
              <table>
                <thead>
                  <tr>
                    {[
                      '区分',
                      '出発元',
                      '目的地',
                      '受入国',
                      '出発人数',
                      '到着',
                      '帰還',
                      '遭難',
                      '期末航行中',
                      '期間内転入',
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key}>
                      <td>
                        {r.mode}
                        {r.mode !== '地上' && <small>{count(r.trips)}便</small>}
                      </td>
                      <td>
                        {w.bases[r.from]?.name ?? r.from}
                        <small>{nation(r.owner)}</small>
                      </td>
                      <td>
                        {w.bases[r.to]?.name ?? (r.body ? '新規入植' : '不明')}
                        <small>{bodyNames[r.body] ?? r.body}</small>
                      </td>
                      <td>{nation(r.host)}</td>
                      <td>{count(r.people)}</td>
                      {statuses.map((k) => (
                        <td key={k}>{count(r[k])}</td>
                      ))}
                      <td>{count(r.transfer)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={4}>該当経路の合計</th>
                    {(['people', ...statuses, 'transfer'] as const).map((k) => (
                      <td key={k}>
                        {count(list.reduce((n, r) => n + r[k], 0))}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
              {pager}
            </div>
          ) : (
            <p>該当する移住記録はありません。</p>
          )}
          <p className="an-note">
            経路は選択範囲を発着する両方向。到着・帰還・遭難・航行中は期間内出発者の期末の内訳です。未到着便の目的地・受入国は乗船時の予定です。期間内転入は前期以前の便を含む選択範囲への実際の転入です。
          </p>
        </>
      )}
    </section>
  )
}
