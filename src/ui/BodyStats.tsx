import { enterprises } from '../sim/factories'
import { Living } from './Living'
import { Combo } from './Combo'
import { useMemo, useState } from 'react'
import { LineChart, type Line } from './LineChart'
import { headcount } from './credits'
import {
  Globe2,
  X,
  Gauge,
  ArrowUpRight,
  MapPin,
  UsersRound,
  Rocket,
  Boxes,
} from 'lucide-react'
import { environments } from '../data/environments'
import { conditions } from '../sim/environment'
import { resources, resourceNames } from '../sim/core'
import { populationRows } from './populationRows'
import { bodySummary, systemShares } from '../sim/bodyStats'
import type { Save } from '../worker/types'
import { amount, colors, date, goods, names, planets } from './common'
import { thumbnail } from './Satellites'
import './bodyStats.css'

type Props = {
  save: Save
  body: string
  page: string
  goPage?: (page: string) => void
  goNation: (id: string) => void
  inspectBody?: (id: string) => void
  openBase: (id: string) => void
}

const palette = [
  '#57d9ff',
  '#f4bb63',
  '#84ecc4',
  '#c7adff',
  '#ff8193',
  '#a1d1ff',
  '#e8ec78',
]
const ink = (i: number) =>
  palette[i] ?? 'hsl(' + ((i * 137.5) % 360) + ' 80% 72%)'
const real = (value: number) =>
  Math.abs(value) < 10
    ? Number(value.toFixed(2)).toLocaleString('ja-JP')
    : amount(value)
const exact = (n: number) => Math.round(n).toLocaleString('ja-JP')
function Population({ save, body }: { save: Save; body: string }) {
  const rows = useMemo(() => populationRows(save), [save])
  const settled = useMemo(() => {
    const all = new Set<string>()
    for (const row of rows)
      for (const id in row.population) if (row.population[id]) all.add(id)
    return planets.filter((id) => all.has(id))
  }, [rows])
  const [ids, setIds] = useState([body])
  const [index, select] = useState<number>()
  const value = rows[index ?? rows.length - 1] ?? rows.at(-1)!
  const { days, lines } = useMemo(
    () => ({
      days: rows.map((r) => r.day),
      lines: ids.map<Line>((id, i) => ({
        key: id,
        name: names[id],
        label: names[id],
        color: ink(i),
        emphasis: ids.length > 1 ? (id === body ? 'main' : 'other') : undefined,
        values: rows.map((row) => row.population[id] ?? 0),
      })),
    }),
    [rows, ids, body],
  )
  const offEarth = settled.filter((id) => id !== 'earth')
  const historyGap = save.series.length > 0 && !save.series[0].population
  return (
    <section className="bs-pop">
      <div className="an-tools">
        <strong>
          <UsersRound />
          比較する天体
        </strong>
        <Combo
          aria-label="比較する天体を追加"
          value=""
          onChange={(e) => {
            if (e.target.value) setIds([...ids, e.target.value])
          }}
        >
          <option value="">比較に追加</option>
          {planets
            .filter((id) => !ids.includes(id))
            .map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
        </Combo>
        <div className="an-switch">
          <button
            onClick={() => setIds([body])}
            aria-pressed={ids.length === 1 && ids[0] === body}
          >
            {names[body]}のみ
          </button>
          <button onClick={() => setIds(settled)} disabled={!settled.length}>
            居住天体
          </button>
          <button
            onClick={() => {
              const rest = ids.filter((id) => id !== 'earth')
              setIds(
                rest.length && ids.includes('earth')
                  ? rest
                  : offEarth.length
                    ? offEarth
                    : ['moon', 'mars'],
              )
            }}
          >
            地球を除く
          </button>
        </div>
      </div>
      <div className="bs-plot">
        <LineChart
          title="居住人口の推移"
          unit="人"
          days={days}
          lines={lines}
          format={headcount}
          integer
          onHover={select}
          waiting="現在の居住人口を表示しています。次の人口記録から推移を確認できます。"
          legend={
            <div className="bs-series" aria-label="比較中の天体">
              {ids.map((id, i) => (
                <button
                  key={id}
                  disabled={ids.length === 1}
                  title={
                    ids.length === 1
                      ? '天体を追加して比較'
                      : names[id] + 'を比較から外す'
                  }
                  onClick={() => setIds(ids.filter((x) => x !== id))}
                >
                  <i style={{ backgroundColor: ink(i) }} />
                  {names[id]}
                  <b>{exact(value.population[id] ?? 0)}人</b>
                  {ids.length > 1 && <X size={15} />}
                </button>
              ))}
            </div>
          }
        />
      </div>
      <small>
        軌道上の拠点を含む居住者を集計。訪問者と船内の乗客は含みません。
        {historyGap &&
          '旧セーブの天体別記録は' + date(rows[0].day) + 'からです。'}
      </small>
    </section>
  )
}

function BodyShares({ save, body }: Pick<Props, 'save' | 'body'>) {
  const shares = useMemo(
    () => systemShares(save.world, body),
    [save.world, body],
  )
  return (
    <div className="bs-shares">
      <strong>太陽系全体に占める{names[body]}の割合</strong>
      {(
        [
          ['居住人口', shares.population],
          ['日産量', shares.production],
          ['累計発送量', shares.out],
          ['累計受取量', shares.inbound],
        ] as const
      ).map(([label, n]) => (
        <span key={label}>
          {label}{' '}
          <b>
            {n === null
              ? '—'
              : n > 0 && n < 0.0001
                ? '0.01%未満'
                : (n * 100).toFixed(2) + '%'}
          </b>
        </span>
      ))}
      <small>
        物流は天体間で到着した資源の累計。各資源をゲーム内単位で合算。
      </small>
    </div>
  )
}

export function BodyStats({
  save,
  body,
  page,
  inspectBody,
  openBase,
  goPage,
}: Props) {
  const w = save.world
  if (page === '人口')
    return (
      <>
        <Population key={body} body={body} save={save} />
      </>
    )
  const summary = bodySummary(w, body)
  if (page === '資源')
    return (
      <div className="bs">
        <div className="bs-tables bs-stock">
          <section>
            <h3>
              <Boxes />
              資源備蓄
            </h3>
            {resources.map((r) => {
              const Icon = goods[r],
                n = summary.stock[r],
                capacity = summary.capacity[r],
                net = summary.balance[r]
              return (
                <div className="bs-row" key={r}>
                  <Icon size={16} color={colors[r]} />
                  {resourceNames[r]}
                  <span className="an-track">
                    <span
                      style={{
                        background: colors[r],
                        width:
                          (capacity ? Math.min(100, (100 * n) / capacity) : 0) +
                          '%',
                      }}
                    />
                  </span>
                  <b title={exact(n) + ' / ' + exact(capacity)}>{real(n)}</b>
                  <small className={net < 0 ? 'loss' : ''}>
                    {net > 0 ? '+' : ''}
                    {real(net)} / 日
                  </small>
                </div>
              )
            })}
            <small>
              バーは保管容量に対する備蓄率。日次収支は生産と消費の差です。輸送・維持・建設への支出は含みません。
            </small>
          </section>
        </div>
      </div>
    )
  const { bases, residents, production, visitors, traffic: t } = summary
  const sites = bases.slice().sort((a, b) => b.population - a.population)
  const env = environments[body],
    req = conditions[body]
  const owners = new Set(bases.map((b) => b.ownerId))
  const medium = {
    rock: '岩石',
    ice: '氷と岩石',
    gas: 'ガス',
    plasma: 'プラズマ',
  }
  return (
    <div className="bs">
      <div className="bs-overview">
        <div>
          <i style={{ backgroundImage: thumbnail(body) }} />
          <strong>{names[body]}</strong>
        </div>
        {(
          [
            ['居住人口', residents, '人'],
            ['総生産', production, ' / 日'],
            [
              '名目GDP / 年',
              w.bodyAccounts?.[body]
                ? w.bodyAccounts[body].gdp * (w.usdPerCr ?? 1)
                : undefined,
              ' Cr',
            ],
            ['稼働拠点', bases.length, ''],
            ['進出国', owners.size, 'か国'],
            ['訪問者', visitors, '人'],
          ] as const
        ).map(([name, value, unit]) => (
          <span
            key={name}
            title={value == null ? '未集計' : exact(value) + unit}
          >
            {name}
            <b>{value == null ? '—' : amount(value) + unit}</b>
          </span>
        ))}
        {inspectBody && (
          <button className="an-action" onClick={() => inspectBody(body)}>
            <Globe2 size={17} />
            天体を見る
          </button>
        )}
      </div>
      <Living bases={bases} rate={w.usdPerCr ?? 1} />
      <BodyShares save={save} body={body} />
      <div className="bs-tables bs-current">
        <section>
          <h3>
            <Gauge />
            現地環境
          </h3>
          <div className="bs-row">
            構成<b>{medium[env.medium]}</b>
          </div>
          <div className="bs-row">
            {req.ground ? '表面重力' : '基準面の重力'}
            <b>{env.gravity} m/s²</b>
          </div>
          <div className="bs-row">
            温度の目安<b>{env.temp} °C</b>
          </div>
          {req.ground && (
            <div className="bs-row">
              気圧<b>{env.pressure ? env.pressure + ' bar' : 'ほぼ真空'}</b>
            </div>
          )}
          <div className="bs-row">
            放射線リスク<b>{env.radiation} / 5</b>
          </div>
          {req.ground && (
            <div className="bs-row">
              地質活動<b>{env.activity} / 5</b>
            </div>
          )}
          <small>放射線と地質活動はゲーム内の相対評価です。</small>
        </section>
        <section>
          <h3>
            <MapPin />
            主要拠点
          </h3>
          {sites.slice(0, 5).map((b) => (
            <button
              className="bs-site"
              key={b.id}
              onClick={() => openBase(b.id)}
            >
              <span>
                {b.name}
                <small>{w.factions[b.ownerId].name}</small>
              </span>
              <b>{b.unmanned ? '無人' : amount(b.population) + '人'}</b>
              <ArrowUpRight size={14} />
            </button>
          ))}
          {!sites.length && (
            <>
              <p className="an-note">稼働中の拠点はありません。</p>
              {req.ground ? (
                <>
                  <h3>有人居住に必要な技術</h3>
                  <div className="bs-row">
                    生命維持<b>Lv. {req.life}</b>
                  </div>
                  <div className="bs-row">
                    採掘<b>Lv. {req.mining}</b>
                  </div>
                  <div className="bs-row">
                    環境工学<b>Lv. {req.terraform}</b>
                  </div>
                </>
              ) : (
                <p className="an-note">地表に拠点を建設できません。</p>
              )}
            </>
          )}
          {!!sites.length && goPage && (
            <button className="bs-more" onClick={() => goPage('施設')}>
              現存施設{' '}
              {sites.reduce((sum, b) => sum + enterprises(b).length, 0)} 件{' '}
              <ArrowUpRight size={14} />
            </button>
          )}
          {!!sites.length && goPage && (
            <button className="bs-more" onClick={() => goPage('拠点')}>
              全{sites.length}拠点を比較 <ArrowUpRight size={14} />
            </button>
          )}
        </section>
        <section>
          <h3>
            <Rocket />
            船舶の動き
          </h3>
          {(
            [
              ['この天体へ航行中', t.incoming],
              ['この天体から航行中', t.outgoing],
              ['出発待ち', t.waiting],
              ['専用船の建造中', t.building],
              ['天体内の移動', t.local],
              ['停泊・滞在中', t.docked],
            ] as const
          ).map(([name, n]) => (
            <div key={name} className="bs-row">
              {name}
              <b>{n} 隻</b>
            </div>
          ))}
          <small>到着予定の乗客　{exact(t.inboundPeople)}人</small>
        </section>
      </div>
    </div>
  )
}
