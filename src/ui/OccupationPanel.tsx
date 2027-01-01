import { useState } from 'react'
import { occupations, schooling, vacancyRate, type OccupationBook } from '../sim/occupations'
import type { Base } from '../sim/types'
import type { Sample } from '../worker/types'
import { headcount, creditAmount, percentPoints } from './credits'
import { LineChart } from './LineChart'
import { Part } from './Part'
import { Note } from './Note'

export function OccupationPanel({
  bases,
  rate,
}: {
  bases: Base[]
  rate: number
}) {
  const books: OccupationBook[] = []
  for (const b of bases)
    if (b.occupations && !b.unmanned && b.status !== 'abandoned')
      books.push(b.occupations)
  if (!books.length) return null
  const sum = (
    key:
      'employed' | 'seeking' | 'wages' | 'vacancies' | 'education' | 'mismatch',
    i: number,
  ) => books.reduce((n, o) => n + o[key][i], 0)
  const jobs = occupations.map((name, i) => ({
    name,
    n: sum('employed', i),
    seeking: sum('seeking', i),
    open: sum('vacancies', i),
    pay: sum('wages', i),
    gap: sum('mismatch', i),
  }))
  const total = jobs.reduce((n, r) => n + r.n, 0)
  const filled = total - jobs[0].n // Subsistence farmers have no employer.
  const vacant = jobs.reduce((n, r) => n + r.open, 0)
  const positions = books.reduce((n, o) => n + o.positions, 0)
  const gap = books.reduce((n, o) => n + o.staffingGap, 0)
  return (
    <Part name="職業・教育">
      <div className="householdPanel">
        <strong>職業別の雇用　直近決算</strong>
        <div>
          欠員率 <b>{percentPoints(filled + vacant ? 100 * vacancyRate(filled, vacant) : null)}</b>
          （欠員 {headcount(vacant)}）　操業上の不足率{' '}
          <b>{percentPoints(positions ? (100 * gap) / positions : null)}</b>
          （不足 {headcount(gap)}）
        </div>
        <div className="houseScroll">
          <table>
            <thead>
              <tr>
                <th>職業</th>
                <th>就業者</th>
                <th>構成比</th>
                <th>欠員</th>
                <th>資格不足</th>
                <th>前職別求職者</th>
                <th>契約月給（Cr）</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}</td>
                  <td>{headcount(r.n)}</td>
                  <td>{percentPoints(total ? (100 * r.n) / total : null)}</td>
                  <td>{headcount(r.open)}</td>
                  <td>{headcount(r.gap)}</td>
                  <td>{headcount(r.seeking)}</td>
                  <td>{creditAmount(r.n ? (rate * r.pay) / r.n : null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>
          欠員は採用残枠のうち、直近の利益と利益傾向から月給を継続して賄えると見込む人数です。滞納中の職場を除き、大学・研究所は予算内の枠を使います。欠員率の分母は自給農民を除く就業者と欠員の合計です。
          操業上の不足率は、各職場で必要人数に届かない人数の合計を必要人数の合計で割った値です。欠員を含むため両者は足しません。資格不足は在籍者のうち技術要件で稼働できない人数です。前職別の求職者は職種ごとの純減から推定し、初職希望者などは含みません。公務員と軍人は公費で賄う業務への兼務分を振り分けています。
        </Note>
        <strong>労働力人口の教育区分</strong>
        <div className="houseScroll">
          <table>
            <thead>
              <tr>
                {schooling.map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {schooling.map((s, i) => (
                  <td key={s}>{headcount(sum('education', i))}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <Note>
          再訓練修了 {headcount(books.reduce((n, o) => n + o.graduates, 0))}
          　自給農民の自家消費{' '}
          {creditAmount(books.reduce((n, o) => n + o.inKind, 0) * rate)}{' '}
          Cr（直近30日）。食料不足や大量失業の際、地球の都市では空いた農地で求職者が自給します。自給農民は無給で、収穫をその日に食べます。
        </Note>
      </div>
    </Part>
  )
}
export function OccupationHistory({
  series,
  id,
}: {
  series: Sample[]
  id: string
}) {
  const [job, select] = useState(0)
  const records = series.filter((r) => r.occupations?.[id])
  if (!records.length) return null
  const name = occupations[job]
  return (
    <section className="laborTrends">
      <label>
        職業別の就業者数　
        <select value={job} onChange={(e) => select(Number(e.target.value))}>
          {occupations.map((s, i) => (
            <option key={s} value={i}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <LineChart
        title={name + 'の就業者数'}
        unit="人"
        days={records.map((r) => r.day)}
        lines={[
          {
            key: name,
            label: name,
            name,
            color: '#73e0ba',
            values: records.map((r) => r.occupations![id][job]),
          },
        ]}
        format={(v) => headcount(v)}
        integer
        waiting="職業別の記録がそろうと推移を表示します。"
      />
    </section>
  )
}
