import { plotsText } from '../sim/plotRecords'
import { useMemo, useState } from 'react'
import type { World } from '../sim/types'
import { companyRows } from '../sim/companyReports'
import { date } from './common'
import { creditAmount, headcount, percentPoints } from './credits'
import { Combo } from './Combo'
import { Note } from './Note'
import { usePages } from './Pages'
import './companyRanking.css'

type Row = ReturnType<typeof companyRows>[number]
type Metric = keyof Row['values']
const labels: Record<Metric, string> = {
  sales: '売上高',
  operating: '営業損益',
  margin: '営業利益率',
  tax: '配賦法人税',
  interest: '本社支払利息',
  fee: '本社管理費',
  net: '推定純損益',
  assets: '推定総資産',
  workers: '従業員換算',
  share: '創業業種の市場占有率',
  valuation: '推定企業価値',
  research: '受託研究費',
  offworld: '宇宙事業数',
  founded: '創業日',
  cash: '本社現金',
  debt: '本社・支店借入',
  score: '繁栄度',
}
const keys = Object.keys(labels) as Metric[]
const title = ({ f }: Row) => f.identity?.name ?? f.specialty + '社 ' + f.id
function format(w: World, row: Row, key: Metric) {
  const n = row.values[key]
  if (n == null) return '―'
  switch (key) {
    case 'workers':
      return headcount(n)
    case 'margin':
    case 'share':
      return percentPoints(n)
    case 'founded':
      return date(n)
    case 'offworld':
      return n + '件'
    case 'score':
      return n + '点'
    default:
      return creditAmount(n * (w.usdPerCr ?? 1)) + ' Cr'
  }
}
function Method() {
  return (
    <Note>
      <p>
        売上、営業損益、推定純損益、受託研究費は直近12決算（360日）の累計です。操業が短い企業と旧保存では記録済みの期だけを合算します。清算企業では最終決算までの成績と現在の残高を示します。
      </p>
      <p>
        推定純損益は区画損益から配賦した法人税、本社の管理費と支払利息を控除します。控除額の内訳は同じ期間の累計で、未記録の期を含む場合は「―」です。出資の配当や売却損益は含みません。受託研究費は研究事業の原価です。
      </p>
      <p>
        推定総資産は本社現金、区画取得費、自社増設の残存簿価、支店の運転・返済留保、自社在庫と輸送中の原価、記録のある事業所の自社準備金、保有出資の合計です。推定企業価値は正の純資産と直近12期の黒字額の5倍を足した参考値です。取引価格は観測していません。
      </p>
      <p>
        創業業種の占有率は直近決算の同業全区画（組合含む）の世界売上に占める割合です。従業員は直近の雇用主別人数か操業区画比による換算値です。宇宙事業数は地球外・軌道の事業所と出資先の軌道施設の合計です。
      </p>
    </Note>
  )
}
export function SectorBreakdown({ w, row }: { w: World; row: Row }) {
  const { sectors: s, periods } = row
  const { rows, pager } = usePages(s.rows, '業種別売上', row.f.id)
  const money = (n?: number) =>
    n == null ? '―' : creditAmount(n * (w.usdPerCr ?? 1)) + ' Cr'
  const partial = s.periods < periods
  if (!periods)
    return <p className="an-note">最初の決算後に業種別売上を表示します。</p>
  return (
    <section aria-label="業種別売上">
      <h4>業種別売上　直近{periods}決算</h4>
      <p>
        累計売上首位　<strong>{s.leaders.join('・') || '―'}</strong>
        　／　最新期の売上首位　<strong>{s.latest.join('・') || '―'}</strong>
      </p>
      {partial && (
        <p className="an-note">
          旧形式の{periods - s.periods}
          決算は内訳がないため、累計の首位判定を保留しています。
        </p>
      )}
      {pager}
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>業種</th>
              <th className="figure">累計売上</th>
              <th className="figure">売上構成比</th>
              <th className="figure">営業損益</th>
              <th className="figure">営業利益率</th>
              <th className="figure">最新期売上</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>
                  {r.name}
                  {r.held ? '' : '（保有終了）'}
                </td>
                <td className="figure">{money(r.sales)}</td>
                <td className="figure">{percentPoints(r.share)}</td>
                <td className="figure">{money(r.operating)}</td>
                <td className="figure">{percentPoints(r.margin)}</td>
                <td className="figure">{money(r.latest)}</td>
              </tr>
            ))}
            {partial && (
              <tr>
                <td>内訳不明（旧形式）</td>
                <td className="figure">{money(s.unknown)}</td>
                <td className="figure">
                  {percentPoints(
                    row.values.sales && row.values.sales > 0
                      ? (100 * s.unknown) / row.values.sales
                      : undefined,
                  )}
                </td>
                <td className="figure">{money(s.unknownOperating)}</td>
                <td className="figure">
                  {percentPoints(
                    s.unknown > 0
                      ? (100 * s.unknownOperating) / s.unknown
                      : undefined,
                  )}
                </td>
                <td className="figure">―</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        決算時に所有していた全区画を合算し、撤退前の実績を含めます。構成比は全社売上に占める割合で、営業利益率は営業損益を売上で割った値です。いずれも労働生産性を表す指標ではありません。
      </p>
    </section>
  )
}
function Profile({ w, row, back }: { w: World; row: Row; back: () => void }) {
  const { f } = row
  const branches = usePages(f.branches, '事業所', f.id)
  const history = usePages([...f.history].reverse(), '企業史', f.id)
  return (
    <section>
      <div className="an-tools">
        <button className="an-action" onClick={back}>
          ← 企業一覧へ戻る
        </button>
        <strong>{title(row)}</strong>
        {f.identity?.reading}　{f.id}
      </div>
      <p>
        {w.factions[f.country]?.name ?? f.country} ／ 創業地{' '}
        {f.identity?.city ?? w.bases[f.home]?.name ?? f.home} ／ 創業者{' '}
        {f.identity?.founder ?? '不明'} ／ 創業業種 {f.specialty}
        {f.closed ? ' ／ 清算 ' + date(f.closed) : ''}
      </p>
      <h4>企業指標　{row.periods}決算分</h4>
      <dl className="firmMetrics">
        {keys.map((k) => (
          <div key={k}>
            <dt>{labels[k]}</dt>
            <dd>{format(w, row, k)}</dd>
          </div>
        ))}
      </dl>
      <SectorBreakdown row={row} w={w} />
      <Method />
      <h4>保有事業所　{f.branches.length}件</h4>
      {branches.pager}
      {branches.rows.map((r) => {
        const b = w.bases[r.base],
          l = b?.plots?.[r.name]?.lots.find((v) => v.owner === f.id)
        return (
          <p key={r.base + '/' + r.name}>
            {b?.name ?? r.base}・{r.name}　{plotsText(l?.units ?? 0)}{' '}
            {l?.stopped ? '停止中' : ''}
          </p>
        )
      })}
      <h4>企業史　直近の記録</h4>
      {history.pager}
      {history.rows.map((event, i) => (
        <p key={i}>
          {date(event.day)}　{event.text}
        </p>
      ))}
    </section>
  )
}
export function CompanyRanking({ w }: { w: World }) {
  const [metric, setMetric] = useState<Metric>('sales')
  const [search, setSearch] = useState('')
  const [country, setCountry] = useState('')
  const [closed, setClosed] = useState(false)
  const [selection, select] = useState<string>()
  const all = useMemo(() => companyRows(w), [w])
  const query = search.trim().toLowerCase()
  const matches = all.filter((r) => {
    const f = r.f
    return (
      !!f.closed === closed &&
      (!country || country === f.country) &&
      [
        title(r),
        f.specialty,
        ...r.sectors.rows.map((s) => s.name),
        f.id,
        f.identity?.founder,
        f.identity?.reading,
        f.identity?.city,
      ].some((s) => s?.toLowerCase().includes(query))
    )
  })
  const sign = metric === 'founded' ? 1 : -1
  matches.sort((a, b) => {
    const x = a.values[metric],
      y = b.values[metric]
    return x == null ? (y == null ? 0 : 1) : y == null ? -1 : sign * (x - y)
  })
  const { page, size, pager, rows } = usePages(
    matches,
    '企業',
    JSON.stringify([metric, query, country, closed]),
  )
  const current = all.find((r) => r.f.id === selection)
  if (current)
    return <Profile row={current} w={w} back={() => select(undefined)} />
  const metrics: Metric[] = ['sales', 'operating', 'net']
  if (!metrics.includes(metric)) metrics.push(metric)
  const top = Math.max(
    1e-9,
    ...matches.map((r) => Math.abs(r.values[metric] ?? 0)),
  )
  return (
    <section className="firmRank">
      <div className="an-tools">
        <strong>世界の独立企業</strong>
        <div className="an-switch">
          <button aria-pressed={!closed} onClick={() => setClosed(false)}>
            存続
          </button>
          <button aria-pressed={closed} onClick={() => setClosed(true)}>
            清算済み
          </button>
        </div>
        <span>{matches.length}社</span>
      </div>
      <div className="an-tools">
        <label>
          順位
          <Combo
            aria-label="企業の順位指標"
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </Combo>
        </label>
        <label>
          所属
          <Combo
            aria-label="企業の所属国"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            <option value="">すべて</option>
            {Object.values(w.factions).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Combo>
        </label>
        <input
          type="search"
          aria-label="企業を検索"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="社名・読み・業種・創業者"
        />
      </div>
      <p className="an-note">
        直近12決算の累計と最新の残高。創業日の順位は古い順です。社名を選ぶと決算と企業史を確認できます。
      </p>
      {pager}
      {rows.length ? (
        <div className="an-scroll">
          <table key={metric}>
            <thead>
              <tr>
                <th>順位</th>
                <th>企業名</th>
                {metrics.map((k) => (
                  <th key={k} data-default-column className="figure">
                    {labels[k]}
                  </th>
                ))}
                <th>所属</th>
                <th>創業業種</th>
                <th>累計売上首位</th>
                <th className="figure">記録</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const n = row.values[metric]
                return (
                  <tr key={row.f.id}>
                    <td>{n == null ? '―' : page * size + i + 1}</td>
                    <td>
                      <button
                        className="an-action"
                        onClick={() => select(row.f.id)}
                      >
                        {title(row)}
                      </button>
                    </td>
                    {metrics.map((k) => (
                      <td key={k} className="figure">
                        {format(w, row, k)}
                        {k === metric && metric !== 'founded' && n != null && (
                          <span
                            className="firmBar"
                            style={{
                              width: (Math.abs(n) / top) * 100 + '%',
                              background: n < 0 ? '#fa907e' : '#65e2b7',
                            }}
                          />
                        )}
                      </td>
                    ))}
                    <td>{w.factions[row.f.country]?.name ?? row.f.country}</td>
                    <td>{row.f.specialty}</td>
                    <td>{row.sectors.leaders.join('・') || '―'}</td>
                    <td className="figure">{row.periods}期</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="an-empty">
          {all.length
            ? '条件に合う企業はありません。'
            : '独立企業はまだ創業していません。'}
        </p>
      )}
      <Method />
    </section>
  )
}
