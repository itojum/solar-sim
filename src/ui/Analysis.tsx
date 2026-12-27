import { countryLimit } from './countryLimit'
import { useCountryComparison } from './CountryComparison'
import { annualSeries, calendarYear } from '../worker/annual'
import { techTotal } from './techLimits'
import { creditAmount } from './credits'
import { gdpSnapshot } from '../sim/accounts'
import { Health } from './Health'
import { Services } from './Services'
import { MovementReport } from './MovementReport'
import { ResearchHistory } from './ResearchHistory'
import { GraphEvents } from './GraphEvents'
import { Chronicle } from './Chronicle'
import { usePages } from './Pages'
import { OpenPart, Part, PartScope } from './Part'
import { averagedWorld } from '../worker/periods'
import { Directory } from './Directory'
import { LaborStats } from './LaborStats'
import { Environment } from './Environment'
import { Businesses } from './Businesses'
import { SupplyBoard } from './SupplyBoard'
import { FreightReport } from './FreightReport'
import { loadRatio } from '../sim/freighter'
import { Combo } from './Combo'
import { WorldStats, economics } from './WorldStats'
import { Brief } from './Brief'
import { briefing } from './briefing'
import { useChanges } from './useChanges'
import { Country } from './Country'
import {
  sections,
  topics,
  partOf,
  labels,
  isDetail,
  isSubject,
  switchSection,
  switchView,
  back,
  visit,
  type Place,
  type Navigation,
  type Section,
} from './navigation'
import {
  ArrowLeft,
  ChartNoAxesCombined,
  LayoutDashboard,
  ChevronRight,
  Globe2,
  Flag,
  Orbit,
  Building2,
  Route,
  History,
} from 'lucide-react'
import { YEAR, START_DAY } from '../sim/core'
import { products } from '../sim/products'
import { Accounts, TradeSummary } from './Accounts'
import { Regions } from './Regional'
import { RegionalMarket } from './RegionalMarket'
import { Settlement, BasePopulation } from './Settlement'
import { Finance, BudgetPies } from './Finance'
import { freight, breakdown } from '../sim/freight'
import { Markets, MarketHistory } from './Markets'
import { BodyStats } from './BodyStats'
import { SatelliteAtlas } from './SatelliteAtlas'
import { mission, idleStatus } from './FleetPanel'
import {
  memo,
  useLayoutEffect,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { compareRange, nationSeries } from './comparisonSeries'
import { LineChart, ChartScope, type Line } from './LineChart'
import { MetricPicker } from './MetricPicker'
import { ArrowDownUp, ChevronDown, ChevronUp } from 'lucide-react'
import { stats } from '../sim/economy'
import { resources, resourceNames } from '../sim/core'
import type { Base, Faction, Goods, HistoryEvent, World } from '../sim/types'
import { solarExclusionAU, routePosition, type Grid } from '../orbit'
import type { Request, Save, Sample } from '../worker/types'
import { amount, colors, date, FlagName, names, planets } from './common'
import { engines } from '../data/economy.json'
import './analysis.css'

type Props = {
  nav: Navigation
  navigate: (next: Navigation) => void
  initialNation?: string
  inspectBody?: (id: string) => void
  save: Save
  jump: (e: HistoryEvent) => void
  grid?: Grid
  send: (r: Request) => void
  openBase: (id: string) => void
  openShip: (id: string) => void
}
type Snapshot = { w: World }
const metrics = ['人口', '名目GDP', '技術', '軍事力']
const units = ['人', ' Cr/年', ' / ' + techTotal, '']
const number = (n: number) => (n > 0 && n < 1 ? n.toPrecision(2) : amount(n))
const volume = (cargo: Goods) => resources.reduce((v, r) => v + cargo[r], 0)
const validBodies = planets.filter((id) => id !== 'sun')

// Live camera callbacks change at frame rate. Keep expensive dashboards tied
// to the last analysis snapshot, while resolving jumps against live state.
export default function Analysis(props: Props) {
  const live = useRef(props)
  useLayoutEffect(() => {
    live.current = props
  })
  const handlers = useMemo(
    () => ({
      openBase: (id: string) => live.current.openBase(id),
      openShip: (id: string) => live.current.openShip(id),
      jump: (e: HistoryEvent) => live.current.jump(e),
      inspectBody: (id: string) => live.current.inspectBody?.(id),
    }),
    [],
  )
  return <Dashboard {...props} {...handlers} />
}
const scopeIcons = {
  世界統計: Globe2,
  国別統計: Flag,
  天体統計: Orbit,
  拠点別統計: Building2,
  航路: Route,
  歴史: History,
}
const Dashboard = memo(Statistics)
function Statistics({
  nav,
  navigate,
  initialNation,
  inspectBody,
  save: liveSave,
  jump,
  grid,
  send,
  openBase,
  openShip,
}: Props) {
  const { current, trail } = nav
  const { section, page, body, parent } = current
  const [smooth, setSmooth] = useState(true)
  const detail = isDetail(current)
  const selectable =
    isDetail(current) &&
    [
      '全体像',
      '基本情報',
      '生産・貿易',
      '国家・天体ランキング',
      '天体別',
      '地域市場',
      '国別',
      '貿易・関税',
      '貿易',
      '経済',
      '雇用・賃金',
      '財政',
      '資源',
      '市場',
      '施設',
    ].includes(page)
  const count = liveSave.average?.count ?? 0
  const averaged = smooth && selectable
  const displayed = useMemo(
    () =>
      averaged && liveSave.average && count > 1
        ? {
            ...liveSave,
            world: averagedWorld(liveSave.world, liveSave.average),
          }
        : liveSave,
    [averaged, liveSave, count],
  )
  const save = useMemo(
    () =>
      detail
        ? displayed
        : {
            ...displayed,
            annualView: true,
            series: annualSeries(displayed.series, displayed.world.day),
          },
    [displayed, detail],
  )
  const latest = save.series.at(-1)
  const w = save.world
  // A window longer than the record would draw the same chart as the whole.
  const recorded = w.day - (liveSave.series[0]?.day ?? w.day)
  const years = recorded > nav.years * YEAR ? nav.years : 0
  const nation =
    w.factions[current.nation]?.id ??
    w.factions[initialNation ?? '']?.id ??
    Object.keys(w.factions)[0]
  const base =
    section === '拠点別統計'
      ? (w.bases[current.base ?? '']?.id ??
        Object.values(w.bases).find((b) => b.bodyId === body)?.id ??
        Object.keys(w.bases)[0])
      : undefined
  const go = (next: Partial<Place>) => navigate(visit(nav, next))
  const goBody = (body: string) => go({ section: '天体統計', body })
  const goNation = (nation: string) => go({ section: '国別統計', nation })
  const goBase = (base: string) =>
    go({ section: '拠点別統計', base, body: w.bases[base].bodyId })
  const national = section === '国別統計',
    planetary = section === '天体統計'
  const period = useMemo(
    () =>
      years
        ? {
            ...save,
            series: save.series.filter((s) => s.day >= w.day - years * YEAR),
          }
        : save,
    [save, w.day, years],
  )
  const scope = national ? 'nation' : base ? 'base' : 'body'
  const id = national ? nation : (base ?? body)
  const choose = (key: string) =>
    go(
      national
        ? { nation: key }
        : base
          ? { base: key, body: w.bases[key].bodyId }
          : { body: key },
    )
  const economy = page === '経済' || page === 'GDP推移'
  const trade = page === '貿易' || page === '貿易・関税' || page === '貿易推移'
  const finance = page === '財政' || page === '財政推移'
  const global = section === '世界統計'
  const labor = page === '経済' || page === '雇用・賃金推移'
  const relevant = () =>
    Object.values(w.bases).filter(
      (b) =>
        b.status !== 'abandoned' &&
        (national
          ? b.ownerId === nation
          : base
            ? b.id === base
            : b.bodyId === body),
    )
  const part = detail ? 'detail' : 'statistics'
  const showChart = !detail
  const route = (key: Section) => navigate(switchSection(nav, key, nation))
  const groups = topics(section, detail)
  const openPart = partOf(current)
  const topic = groups.find((g) => g.tabs.some((t) => t.page === page))
  const open = (page: string, part?: string) =>
    go(base ? { page, part, base } : { page, part })
  const comparison = page === '衛星比較'
  const subject = comparison
    ? '衛星の比較'
    : national
      ? w.factions[nation].name
      : base
        ? w.bases[base].name
        : planetary
          ? names[body]
          : section === '世界統計'
            ? '太陽系全体'
            : labels[section]
  const pageName = (key: string) =>
    !detail && key === '人口' ? (national ? '人口・国力推移' : '人口推移') : key
  const place = national
    ? '国'
    : base
      ? '拠点 ・ ' +
        names[w.bases[base].bodyId] +
        ' ・ ' +
        w.factions[w.bases[base].ownerId].name
      : planetary
        ? '天体'
        : undefined
  const settled =
    w.accountsDay != null && w.accountsDay > START_DAY
      ? w.accountsDay
      : undefined
  const span = !count
    ? settled != null
      ? '最新決算'
      : '初回決算前'
    : averaged
      ? '直近' + count + '期（' + count * 30 + '日）の平均'
      : '最新の1期（30日）'
  const scopeValue = useMemo(
    () => ({
      subject:
        global && (page === '人口動態' || page === '品目別産出量')
          ? '太陽系'
          : subject,
      years,
    }),
    [subject, years, global, page],
  )
  const signals = useMemo(() => {
    if (!detail) return []
    const world =
      section === '世界統計'
        ? economics(save, 2, false, averaged).latest
        : undefined
    return briefing(
      {
        save,
        section,
        page,
        part: openPart,
        id,
        averaged,
        bases: Object.values(w.bases).filter(
          (b) =>
            section === '世界統計' ||
            (national
              ? b.ownerId === nation
              : base
                ? b.id === base
                : b.bodyId === body),
        ),
      },
      world && { growth: world.deltaReal, inflation: world.inflation },
    )
  }, [
    detail,
    save,
    section,
    page,
    openPart,
    id,
    averaged,
    w,
    national,
    nation,
    base,
    body,
  ])
  const content = useRef<HTMLDivElement>(null)
  const { announce, remember } = useChanges(content, averaged)
  const average = (next: boolean) => {
    if (next === smooth) return
    remember()
    setSmooth(next)
  }
  return (
    <>
      <div className={'an analysisScope' + (detail ? ' isDetail' : '')}>
        <button
          className="an-action"
          disabled={!trail.length}
          onClick={() => navigate(back(nav))}
        >
          <ArrowLeft size={16} />
          戻る
        </button>
        <span className="scopeLabel">対象の種類</span>
        <nav
          className="tabs analysisTabs"
          aria-label={detail ? '詳細の対象' : '統計の種類'}
        >
          {(Object.keys(sections) as Section[]).map((key) => {
            if (!detail && !isSubject(key)) return null
            const Icon = scopeIcons[key]
            return (
              <button
                key={key}
                className={key === section ? 'active' : ''}
                aria-pressed={key === section}
                onClick={() => {
                  if (key !== section) route(key)
                }}
              >
                <Icon size={16} />
                {labels[key]}
              </button>
            )
          })}
        </nav>
        {isSubject(section) && (
          <button
            className="an-action goToStatistics"
            onClick={() => navigate(switchView(nav, !detail))}
          >
            {detail ? (
              <ChartNoAxesCombined size={16} />
            ) : (
              <LayoutDashboard size={16} />
            )}
            {detail ? section + 'を開く' : labels[section] + 'の詳細を開く'}
            <ChevronRight size={14} />
          </button>
        )}
      </div>
      <div className="analysisBody">
        <div className="an analysisNav">
          <nav
            aria-label={
              (detail ? labels[section] + 'の詳細' : section) + 'の項目'
            }
          >
            {groups.map(({ name, tabs }) => (
              <button
                key={name}
                data-page={tabs[0].page}
                aria-pressed={name === topic?.name}
                onClick={() => {
                  if (name !== topic?.name) open(tabs[0].page, tabs[0].part)
                }}
              >
                {pageName(name)}
              </button>
            ))}
          </nav>
        </div>
        <div className="analysisMain">
          <header className="an subjectBar">
            <div className="subjectName">
              <h1>
                {national ? <FlagName f={w.factions[nation]} /> : subject}
              </h1>
              <span>
                {place && (
                  <>
                    {place}
                    <i />
                  </>
                )}
                <b>{pageName(topic?.name ?? page)}</b>
              </span>
            </div>
            <div className="subjectPicker">
              {national && (
                <Combo
                  aria-label={detail ? '詳細を表示する国' : '統計を表示する国'}
                  searchLimit={page === '人口' ? countryLimit(w) : undefined}
                  closedLabel="国を変更"
                  value={nation}
                  onChange={(e) => go({ nation: e.target.value })}
                >
                  {Object.values(w.factions).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                      {f.extinct
                        ? '（消滅）'
                        : f.mergedInto
                          ? '（合併済）'
                          : ''}
                    </option>
                  ))}
                </Combo>
              )}
              {base && (
                <Combo
                  aria-label={
                    detail ? '詳細を表示する拠点' : '統計を表示する拠点'
                  }
                  closedLabel="拠点を変更"
                  value={base}
                  onChange={(e) =>
                    go({
                      base: e.target.value,
                      body: w.bases[e.target.value].bodyId,
                    })
                  }
                >
                  {Object.values(w.bases).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} · {names[b.bodyId]} ·{' '}
                      {w.factions[b.ownerId].name}
                    </option>
                  ))}
                </Combo>
              )}
              {planetary && !comparison && (
                <Combo
                  aria-label={
                    detail ? '詳細を表示する天体' : '統計を表示する天体'
                  }
                  closedLabel="天体を変更"
                  value={body}
                  onChange={(e) => go({ body: e.target.value })}
                >
                  {planets.map((k) => (
                    <option key={k} value={k}>
                      {names[k]}
                    </option>
                  ))}
                </Combo>
              )}
            </div>
            {selectable && (
              <div className="periodControl">
                <span
                  className="periodNow"
                  title="年換算額は1期あたりの平均から算出します。残高・在庫・契約と予測は最新値です。"
                  tabIndex={0}
                >
                  集計期間 <b>{span}</b>
                  {settled != null && <time>{date(settled)} 決算</time>}
                </span>
                <div
                  className="an-switch"
                  role="group"
                  aria-label="決算の集計期間"
                >
                  <button
                    aria-pressed={smooth}
                    disabled={count < 2}
                    title={
                      count < 12
                        ? '決算が12期そろうまでは、記録済みの期間で平均します'
                        : undefined
                    }
                    onClick={() => average(true)}
                  >
                    {count > 1 && count < 12
                      ? '直近' + count * 30 + '日平均'
                      : '直近1年平均'}
                  </button>
                  <button
                    aria-pressed={!smooth}
                    disabled={count < 2}
                    onClick={() => average(false)}
                  >
                    最新決算
                  </button>
                </div>
              </div>
            )}
            {showChart && (
              <div className="periodControl">
                <span>グラフ期間</span>
                <div className="an-switch" role="group" aria-label="グラフ期間">
                  {[10, 50, 0].map((y) => (
                    <button
                      key={y}
                      aria-pressed={years === y}
                      disabled={
                        recorded <= y * YEAR || (!y && recorded <= 10 * YEAR)
                      }
                      title={
                        y && recorded <= y * YEAR
                          ? '記録が' + y + '年を超えると選べます'
                          : undefined
                      }
                      onClick={() => navigate({ ...nav, years: y })}
                    >
                      {y ? '直近' + y + '年' : '全期間'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </header>
          {topic && topic.tabs.length > 1 && (
            <nav className="subTabs" aria-label={topic.name + 'の表示'}>
              {topic.tabs.map((t) => {
                const now = t.page === page && t.part === openPart
                return (
                  <button
                    key={t.page + '/' + (t.part ?? '')}
                    data-page={t.page}
                    data-part={t.part}
                    aria-pressed={now}
                    onClick={() => now || open(t.page, t.part)}
                  >
                    {t.name}
                  </button>
                )
              })}
            </nav>
          )}
          <p className="srOnly" role="status">
            {announce}
          </p>
          <div
            ref={content}
            className={
              detail ? 'analysisContent detailContent' : 'analysisContent'
            }
            key={[section, page, id].join(':')}
          >
            <div className="an">
              <ChartScope.Provider value={scopeValue}>
                <PartScope.Provider value={openPart}>
                  <OpenPart.Provider value={(name) => open(page, name)}>
                    <GraphEvents
                      w={w}
                      years={years}
                      enabled={showChart && !global && !planetary}
                      subject={global ? undefined : id}
                      jump={jump}
                    >
                      <Brief signals={signals} />
                      {showChart && (
                        <p className="an-note">
                          暦年別 ・{' '}
                          {latest?.annual &&
                          calendarYear(latest.day) === calendarYear(w.day) ? (
                            <>
                              {calendarYear(w.day)}年は
                              {date(latest.annual.first)}〜{date(latest.day)}
                              の決算{latest.annual.count}期分
                              {!latest.annual.complete && '（途中集計）'}
                            </>
                          ) : (
                            '今年は決算前です。'
                          )}{' '}
                          金額や件数は年内の合計、人数・残高・価格は最終決算時点です。
                          {period.series.some(
                            (s) => s.annual?.legacy || s.annual?.legacyFlows,
                          ) &&
                            '旧記録で年計を復元できない指標は表示を省きます。'}
                        </p>
                      )}
                      {(page === '研究・設備推移' ||
                        page === '人口動態' ||
                        page === '医療・健康推移') && (
                        <ResearchHistory
                          key={page}
                          population={page === '人口動態'}
                          migration={
                            page === '人口動態' && (
                              <MovementReport
                                key={years}
                                w={w}
                                scope={global ? 'world' : scope}
                                id={id}
                                years={years}
                              />
                            )
                          }
                          health={page === '医療・健康推移'}
                          save={period}
                          scope={global ? 'world' : scope}
                          id={id}
                        />
                      )}
                      {section === '世界統計' &&
                        page !== '研究・設備推移' &&
                        page !== '人口動態' &&
                        page !== 'サービス' &&
                        page !== '医療・健康' &&
                        page !== '医療・健康推移' &&
                        (page === '国家一覧' || page === '天体一覧' ? (
                          <Directory
                            w={w}
                            byBody={page === '天体一覧'}
                            inspect={page === '天体一覧' ? goBody : goNation}
                            goBase={goBase}
                          />
                        ) : (
                          <WorldStats
                            averaged={averaged}
                            save={save}
                            page={page}
                            years={detail ? 0 : years}
                            goNation={goNation}
                            goBody={goBody}
                          />
                        ))}
                      {base && page === '基本情報' && (
                        <Settlement
                          save={save}
                          base={w.bases[base]}
                          goFacilities={() => go({ page: '施設', base })}
                          openBase={openBase}
                          goBody={goBody}
                          goNation={goNation}
                        />
                      )}
                      {base && page === '人口' && (
                        <BasePopulation save={period} base={w.bases[base]} />
                      )}
                      {(page === '国別' || page === '天体別') && (
                        <Regions
                          w={w}
                          bases={relevant()}
                          market={(key) =>
                            go({
                              section: '国別統計',
                              page: '地域市場',
                              nation: national ? nation : key,
                              body: national ? key : body,
                            })
                          }
                          byBody={national}
                          inspect={national ? goBody : goNation}
                          goBase={goBase}
                        />
                      )}
                      {(page === '地域市場' || page === '地域市場の推移') && (
                        <RegionalMarket
                          save={detail ? save : period}
                          nation={nation}
                          body={body}
                          history={!detail}
                          goBody={(body) => go({ body })}
                          goBase={goBase}
                        />
                      )}
                      {page === '歴史' && (
                        <Chronicle
                          w={w}
                          actor={planetary ? undefined : (base ?? nation)}
                          location={planetary ? body : undefined}
                          jump={jump}
                        />
                      )}
                      {national && (
                        <>
                          {trade && detail && (
                            <Part name="収支">
                              <TradeSummary world={w} id={id} scope={scope} />
                            </Part>
                          )}
                          {finance && detail && (
                            <Part name="収支">
                              <BudgetPies
                                f={w.factions[nation]}
                                rate={w.usdPerCr ?? 1}
                              />
                            </Part>
                          )}
                          {page === '人口' && (
                            <Comparison
                              key={nation}
                              save={period}
                              nation={nation}
                            />
                          )}
                          {[
                            '基本情報',
                            '主要人物',
                            '領土',
                            '軍事',
                            '外交',
                            '技術',
                          ].includes(page) && (
                            <Country
                              send={send}
                              save={save}
                              id={nation}
                              page={page}
                              goPage={(page) => go({ page, nation })}
                              goNation={goNation}
                              goBody={goBody}
                            />
                          )}
                          {(finance || page === '貿易・関税') && (
                            <Finance
                              save={save}
                              id={nation}
                              years={years}
                              mode={finance ? '財政' : '貿易'}
                              part={part}
                              goNation={goNation}
                            />
                          )}
                        </>
                      )}
                      {planetary && (
                        <>
                          {page === '天体環境' && (
                            <section className="an-bodyEnvironment">
                              <Environment w={w} body={body} />
                            </section>
                          )}
                          {['基本情報', '人口', '資源'].includes(page) && (
                            <BodyStats
                              save={period}
                              page={page}
                              body={body}
                              goPage={(page) => go({ page, body })}
                              inspectBody={inspectBody}
                              openBase={goBase}
                              goNation={goNation}
                            />
                          )}
                          {page === '市場価格推移' && (
                            <MarketHistory save={period} body={body} />
                          )}
                          {page === '市場' && (
                            <Markets
                              body={body}
                              save={period}
                              openBase={goBase}
                              openShip={openShip}
                            />
                          )}
                          {page === '拠点' && (
                            <Bases w={w} body={body} openBase={goBase} />
                          )}
                          {page === '衛星比較' && (
                            <SatelliteAtlas
                              w={w}
                              initial={parent}
                              inspect={goBody}
                            />
                          )}
                        </>
                      )}
                      {page === '医療・健康' && (
                        <Health
                          w={w}
                          bases={global ? Object.values(w.bases) : relevant()}
                        />
                      )}
                      {page === 'サービス' && (
                        <Services
                          w={liveSave.world}
                          bases={
                            global
                              ? Object.values(liveSave.world.bases)
                              : relevant().map(
                                  (b) => liveSave.world.bases[b.id],
                                )
                          }
                        />
                      )}
                      {page === '施設' && (
                        <Businesses
                          world={w}
                          bases={relevant()}
                          openBase={base ? undefined : goBase}
                        />
                      )}
                      {!global &&
                        (economy ||
                          trade ||
                          (page === '資源' && openPart !== '備蓄')) && (
                          <Accounts
                            current={liveSave.world}
                            averaged={averaged}
                            years={detail ? 0 : years}
                            save={economy ? save : period}
                            scope={scope}
                            id={id}
                            choose={choose}
                            goNation={goNation}
                            openBase={openBase}
                            inventory={page === '資源'}
                            externalTradeSummary={national && detail && trade}
                            trade={trade}
                            part={part}
                          />
                        )}
                      {labor && !global && (
                        <LaborStats
                          part={part}
                          id={id}
                          save={period}
                          bases={relevant()}
                        />
                      )}
                      {page === '資源の流れ' && (
                        <Flow w={w} series={save.series} />
                      )}
                      {page === '艦隊' && <Fleet w={w} openShip={openShip} />}
                      {page === '貨物船の運航' && <FreightReport w={w} />}
                      {page === '定期航路・造船' && (
                        <SupplyBoard
                          w={w}
                          goNation={goNation}
                          goBase={goBase}
                          openShip={openShip}
                        />
                      )}
                      {page === '打ち上げ適期' && (
                        <Launch day={w.day} grid={grid} send={send} />
                      )}
                      {page === '系統図' && <Ancestry w={w} />}
                      {page === '年表' && <Chronicle w={w} jump={jump} />}
                    </GraphEvents>
                  </OpenPart.Provider>
                </PartScope.Provider>
              </ChartScope.Provider>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

function samples(save: Save, factions: Faction[]) {
  const { series, world } = save
  const rows: Sample[] = []
  // Preserve pre- and post-intervention values while enforcing strictly increasing x values.
  for (const s of series) {
    const prev = rows.at(-1)
    if (prev && s.day <= prev.day) rows.push({ ...s, day: prev.day + 0.00001 })
    else rows.push(s)
  }
  if (!rows.length || (!save.annualView && rows.at(-1)!.day < world.day))
    rows.push({
      day: world.day,
      gdp: gdpSnapshot(world),
      data: Object.fromEntries(factions.map((f) => [f.id, stats(world, f.id)])),
    })
  return rows
}
function Comparison({ save, nation }: { save: Save; nation: string }) {
  const [metric, setMetric] = useState(0)
  const {
    countries: factions,
    picker,
    remove,
  } = useCountryComparison(save.world, nation)
  const [cursor, setCursor] = useState<number>()
  const [logScale, setLogScale] = useState<boolean>()
  const rows = useMemo(() => samples(save, factions), [save, factions])
  const shown = useMemo(
    () =>
      factions.map((f) => ({
        f,
        ...nationSeries(rows, f, metric, save.world.usdPerCr),
      })),
    [rows, factions, metric, save.world.usdPerCr],
  )
  const { hasData, start, log } = compareRange(shown, rows.length)
  const format = (n: number) =>
    (metric === 1 ? creditAmount(n) : number(n)) + units[metric]
  const logarithmic = logScale ?? log
  const last = rows.length - 1,
    selected =
      cursor != null && cursor >= start && cursor <= last ? cursor : last
  const hasSpan = save.world.day > rows[0].day
  const { days, lines } = useMemo(
    () => ({
      days: rows.slice(start).map((s) => s.day),
      lines: shown.map<Line>(({ f, values }) => ({
        key: f.id,
        name: f.name,
        label: f.name,
        color: f.color,
        emphasis:
          shown.length > 1 ? (f.id === nation ? 'main' : 'other') : undefined,
        values: start ? values.slice(start) : values,
      })),
    }),
    [rows, shown, start, nation],
  )
  const before = rows.findIndex(
    (row) => row.day >= save.world.day && row.day <= save.world.day + 0.00001,
  )
  return (
    <>
      <div className="an-tools chartTools">
        <MetricPicker
          labels={metrics}
          value={metric}
          onChange={(i) => {
            setCursor(undefined)
            setMetric(i)
          }}
        />
        <div className="an-switch" role="group" aria-label="縦軸の尺度">
          {['線形', '対数'].map((label, i) => (
            <button
              key={label}
              aria-pressed={logarithmic === Boolean(i)}
              onClick={() => {
                setCursor(undefined)
                setLogScale(Boolean(i))
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {picker}
      </div>
      <LineChart
        title={metrics[metric] + 'の推移'}
        unit={
          ['人', '年計 Cr', '段階（最大' + techTotal + '）', '戦力'][metric]
        }
        days={days}
        lines={lines}
        log={logarithmic}
        integer={metric === 0}
        format={format}
        onHover={(i) => setCursor(i == null ? undefined : start + i)}
        waiting={
          hasSpan && !hasData
            ? 'この期間に選択国の記録はありません。'
            : '記録が2点そろうと推移を表示します。'
        }
        legend={
          <div className="an-trendLegend" aria-label="推移の表示対象">
            {shown.map(({ f, values }) => {
              const n = values[selected]
              const initial = values[before]
              const delta =
                selected === last && n != null && initial != null
                  ? n - initial
                  : 0
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setCursor(undefined)
                    remove(f.id)
                  }}
                  aria-pressed
                  title={f.id === nation ? '選択中の国家' : '比較から外す'}
                  disabled={f.id === nation}
                  data-main={f.id === nation || undefined}
                >
                  <i className="keyLine" style={{ background: f.color }} />
                  <FlagName f={f} />
                  {f.id === nation ? <em>選択中</em> : '×'}
                  <b title={n?.toLocaleString('ja-JP')}>
                    {n == null
                      ? rows[selected].day < f.founded
                        ? '建国前'
                        : '記録なし'
                      : format(n)}
                    {delta !== 0 && (
                      <small
                        style={{
                          display: 'block',
                          color: delta > 0 ? '#56e8b3' : '#ff9188',
                        }}
                      >
                        介入 {delta > 0 ? '+' : '−'}
                        {amount(Math.abs(delta))}
                      </small>
                    )}
                  </b>
                </button>
              )
            })}
          </div>
        }
      />
      {logarithmic && (
        <p className="an-note">
          対数表示では、0も表示できるように各値に1を加えてから対数を取ります。目盛りと数値は実数です。
        </p>
      )}
    </>
  )
}

const numeric = [
  'population',
  'production',
  'unrest',
  'identity',
  'damage',
] as const
type SortKey = (typeof numeric)[number] | 'name' | 'ownerId'
const sortNames: Record<SortKey, string> = {
  population: '人口',
  production: '生産量 / 日',
  unrest: '不満 / 100',
  identity: '独自性 / 100',
  damage: '損傷率',
  name: '拠点',
  ownerId: '勢力',
}
function Bases({
  w,
  openBase,
  body,
}: Snapshot & { body: string } & Pick<Props, 'openBase'>) {
  const [key, setKey] = useState<SortKey>('population')
  const [asc, setAsc] = useState(false)
  const value = (b: Base) =>
    key === 'ownerId' ? w.factions[b.ownerId].name : (b[key] ?? 0)
  const all = Object.values(w.bases)
    .filter((b) => body === b.bodyId)
    .sort((a, b) => {
      const av = value(a),
        bv = value(b)
      return (
        (asc ? 1 : -1) *
        (typeof av === 'string'
          ? av.localeCompare(String(bv), 'ja')
          : av - Number(bv))
      )
    })
  const keys: SortKey[] = ['name', 'ownerId', ...numeric]
  const { rows, pager } = usePages(all, '拠点', key + asc)
  return (
    <>
      <div className="an-tools">
        <span>{all.length} 拠点</span>
        {pager}
      </div>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {keys.map((k) => {
                const Icon =
                  k === key ? (asc ? ChevronUp : ChevronDown) : ArrowDownUp
                return (
                  <th key={k}>
                    <button
                      onClick={() => {
                        setAsc(
                          k === key ? !asc : !numeric.some((id) => id === k),
                        )
                        setKey(k)
                      }}
                    >
                      {sortNames[k]}
                      <Icon
                        size={13}
                        color={k === key ? '#5bd9ff' : undefined}
                      />
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} onClick={() => openBase(b.id)}>
                <td>
                  <button>{b.name}</button>
                </td>
                <td>
                  <FlagName f={w.factions[b.ownerId]} />
                </td>
                <td>{amount(b.population)}</td>
                <td>{number(b.production)}</td>
                <td>{Math.round(b.unrest)}</td>
                <td>{Math.round(b.identity)}</td>
                <td>{Math.round((b.damage ?? 0) * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Flow({ w, series }: Snapshot & { series: Sample[] }) {
  const [years, period] = useState(0)
  const start = new Date(946728000000 + w.day * 86400000)
  start.setUTCFullYear(start.getUTCFullYear() - years)
  const cutoff = (start.getTime() - 946728000000) / 86400000
  const previous = years
    ? series.find((s) => s.freight && s.day >= cutoff && s.day < w.day)
    : undefined
  const rows = breakdown(freight(w), previous?.freight)
  const recent = years > 0 && !previous

  const routes = Object.entries(w.flows).sort(
    (a, b) => volume(b[1]) - volume(a[1]),
  )
  const max = Math.max(1, ...routes.map(([, v]) => volume(v)))
  const list = usePages(routes, '航路')
  return (
    <>
      <Part name="品目別">
        <div className="an-tools">
          <strong>基礎5品目の天体間輸送</strong>
          <div className="an-switch">
            {[0, 10, 100].map((n) => (
              <button
                key={n}
                aria-pressed={years === n}
                onClick={() => period(n)}
              >
                {n ? '直近' + n + '年' : '累計'}
              </button>
            ))}
          </div>
          <time>
            {previous ? date(previous.day) + ' 〜 ' : ''}
            {date(w.day)}
          </time>
        </div>
        {recent ? (
          <p className="an-note">
            期間内の比較記録がありません。時間を進めると自動で更新されます。
          </p>
        ) : (
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  <th>品目</th>
                  <th>地球 → 地球外</th>
                  <th>地球外 → 地球</th>
                  <th>地球外 → 地球外</th>
                  <th>地球外発の割合</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ r, earth, inward, between, share }) => (
                  <tr key={r}>
                    <td style={{ color: colors[r] }}>{resourceNames[r]}</td>
                    {[earth, inward, between].map((n, i) => (
                      <td key={i} title={n.toLocaleString('ja-JP')}>
                        {number(n)}
                      </td>
                    ))}
                    <td>
                      {share === null ? '—' : (share * 100).toFixed(2) + '%'}
                      <span
                        className="an-track"
                        style={{
                          display: 'inline-block',
                          width: 110,
                          marginLeft: 14,
                        }}
                      >
                        <span
                          style={{
                            display: 'block',
                            background: colors[r],
                            width: (share ?? 0) * 100 + '%',
                          }}
                        />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="an-note">
          同一天体内の移動を除き、到着先が受け取った物資を品目別に集計します。地球外発には地球に戻る便も含みます。期間指定では期間内の最初の記録から計算します。単位は品目ごとに異なり、重量や金額は表しません。
        </p>
      </Part>
      <Part name="航路別">
        <div className="an-tools">
          <strong>航路別の累計受取量（基礎5品目）</strong>
          {list.pager}
        </div>
        {routes.length > 0 && (
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  <th>出発</th>
                  <th>到着</th>
                  <th>輸送量の内訳</th>
                  {resources.map((r) => (
                    <th key={r} style={{ color: colors[r] }}>
                      {resourceNames[r]}
                    </th>
                  ))}
                  <th>合計</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map(([route, v]) => {
                  const [from, to] = route.split('|')
                  return (
                    <tr key={route}>
                      <td>{names[from]}</td>
                      <td>{names[to]}</td>
                      <td>
                        <span className="an-track an-flow">
                          {resources.map((r) => (
                            <span
                              key={r}
                              style={{
                                background: colors[r],
                                width: (100 * v[r]) / max + '%',
                              }}
                            />
                          ))}
                        </span>
                      </td>
                      {resources.map((r) => (
                        <td key={r}>{number(v[r])}</td>
                      ))}
                      <td>{number(volume(v))}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {!routes.length && (
          <p className="an-empty">
            まだ輸送記録がありません。資源が不足した拠点に輸送船が到着すると、受け取った量を記録します。
          </p>
        )}
      </Part>
    </>
  )
}

function Fleet({ w, openShip }: Snapshot & Pick<Props, 'openShip'>) {
  const ships = Object.values(w.ships).sort(
    (a, b) => (a.route?.arrive ?? 0) - (b.route?.arrive ?? 0),
  )
  const { rows, pager } = usePages(ships, '艦船')
  if (!ships.length)
    return (
      <p className="an-empty">
        現在、活動中の艦船はありません。開拓・輸送・戦闘のために派遣された艦船がここに表示されます。
      </p>
    )
  return (
    <>
      <div className="an-tools">
        <strong>活動中の艦船</strong>
        <span>{ships.length} 隻</span>
        {pager}
      </div>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {[
                '艦船',
                '所属',
                '現在位置',
                '出発地 → 目的地',
                '出航',
                '到着予定',
                '残り Δv',
                '積荷・乗員・戦力',
                '船級・積載率',
              ].map((m) => (
                <th key={m}>{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const r = s.route
              const pos =
                s.readyDay != null && w.day < s.readyDay
                  ? names[s.bodyId] +
                    ' 建造中 ・ ' +
                    date(s.readyDay) +
                    ' 完成予定'
                  : !r
                    ? names[s.bodyId] + ' ' + idleStatus(s)
                    : w.day >= r.arrive
                      ? names[r.to] + ' 入港待ち'
                      : w.day < r.depart
                        ? names[r.from] + ' 待機中'
                        : '太陽から ' +
                          Math.hypot(...routePosition(r, w.day)).toFixed(2) +
                          ' AU'
              const details = s.contract
                ? products[s.contract.item].name +
                  ' ' +
                  number(s.contract.quantity) +
                  (s.parcels ? ` ほか${s.parcels.length}件` : '')
                : s.travel
                  ? amount(s.passengers) + '人'
                  : s.kind === 'cargo'
                    ? resources
                        .filter((k) => s.cargo[k] > 0)
                        .map((k) => resourceNames[k] + ' ' + number(s.cargo[k]))
                        .join('　')
                    : s.kind === 'warship'
                      ? '戦力 ' + Math.round(s.strength)
                      : s.unmanned
                        ? '無人採掘'
                        : amount(s.passengers) + '人'
              return (
                <tr key={s.id} onClick={() => openShip(s.id)}>
                  <td>
                    <button>{s.name}</button>　{mission(s).label}
                  </td>
                  <td>
                    <FlagName f={w.factions[s.ownerId]} />
                  </td>
                  <td>{pos}</td>
                  <td>
                    {r ? names[r.from] + ' → ' + names[r.to] : names[s.bodyId]}
                  </td>
                  <td>{r ? date(r.depart) : '―'}</td>
                  <td>{r ? date(r.arrive) : '到着済み'}</td>
                  <td>{s.dvLeft.toFixed(2)} km/s</td>
                  <td>{details || '―'}</td>
                  <td>
                    {s.freighter
                      ? s.freighter.className +
                        ' ・ ' +
                        (100 * loadRatio(s.freighter, s.freighter)).toFixed(1) +
                        '%'
                      : (s.delivery?.hull.className ?? '―')}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Launch({
  grid,
  send,
  day,
}: Pick<Props, 'grid' | 'send'> & { day: number }) {
  // A live snapshot changes every few ticks. Keep the requested epoch
  // stable until the observer changes the route or explicitly refreshes it.
  const [request, setRequest] = useState(() => ({
    pair: ['earth', 'mars'],
    day,
    previous: grid,
  }))
  const pair = request.pair
  const [from, to] = pair
  const waiting = !grid || request.previous === grid
  useEffect(() => {
    send({ type: 'grid', from, to, day: request.day })
  }, [from, to, request.day, send])
  return (
    <>
      <div className="an-tools">
        {['出発天体', '到着天体'].map((label, i) => (
          <label key={label}>
            {label}
            <Combo
              value={pair[i]}
              disabled={waiting}
              onChange={(e) =>
                setRequest({
                  pair: i ? [from, e.target.value] : [e.target.value, to],
                  day,
                  previous: grid,
                })
              }
            >
              {validBodies.map((id) => (
                <option key={id} value={id} disabled={id === pair[1 - i]}>
                  {names[id]}
                </option>
              ))}
            </Combo>
          </label>
        ))}
        <time>{date(request.day)} 基準</time>
        <button
          className="an-action"
          disabled={waiting || request.day === day}
          onClick={() => setRequest({ pair, day, previous: grid })}
        >
          最新日で再計算
        </button>
        <span>
          赤は航行不可（太陽中心から {solarExclusionAU} AU 以内の通過を含む）
        </span>
      </div>
      {waiting ? (
        <p className="an-empty">航路を計算中…</p>
      ) : (
        <Porkchop key={pair.join()} grid={grid} />
      )}
    </>
  )
}

const palette = [
  [103, 246, 210],
  [50, 177, 242],
  [62, 87, 177],
  [60, 42, 99],
  [26, 26, 54],
]
const colorScale = palette.map((v) => 'rgb(' + v.join(',') + ')').join(',')
function Porkchop({ grid }: { grid: Grid }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { dv, depart, duration } = grid
  const best = useMemo(() => dv.indexOf(Math.min(...dv)), [dv])
  const [active, setActive] = useState(best)
  const low = dv[best],
    high = Math.max(8, low * 4)
  const column = active % depart.length,
    row = Math.floor(active / depart.length)
  const required = engines.findIndex((v) => v >= dv[active])
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    dv.forEach((value, i) => {
      const t =
        (Number.isFinite(value)
          ? Math.min(1, (value - low) / (high - low))
          : 1) *
        (palette.length - 1)
      const index = Math.min(palette.length - 2, Math.floor(t))
      const color = palette[index].map((v, c) =>
        Math.round(v + (palette[index + 1][c] - v) * (t - index)),
      )
      ctx.fillStyle = Number.isFinite(value)
        ? 'rgb(' + color.join(',') + ')'
        : '#9a3348'
      ctx.fillRect(
        i % depart.length,
        duration.length - 1 - Math.floor(i / depart.length),
        1,
        1,
      )
    })
  }, [dv, depart, duration, low, high])
  const choose = (x: number, y: number) => {
    const col = Math.min(depart.length - 1, Math.max(0, Math.floor(x)))
    const r = Math.min(duration.length - 1, Math.max(0, Math.floor(y)))
    setActive(r * depart.length + col)
  }
  return (
    <div className="an-window">
      <div className="an-map">
        <div className="an-y">
          <span>{duration.at(-1)}日</span>
          <span>飛行日数</span>
          <span>{duration[0]}日</span>
        </div>
        <div className="an-mesh">
          <canvas
            ref={canvas}
            width={depart.length}
            height={duration.length}
            tabIndex={0}
            aria-label="必要Δvの分布。ポインターまたは矢印キーで選択"
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              choose(
                ((e.clientX - rect.left) / rect.width) * depart.length,
                ((rect.bottom - e.clientY) / rect.height) * duration.length,
              )
            }}
            onKeyDown={(e) => {
              const move: Record<string, number[]> = {
                ArrowLeft: [-1, 0],
                ArrowRight: [1, 0],
                ArrowUp: [0, 1],
                ArrowDown: [0, -1],
              }
              if (!move[e.key]) return
              e.preventDefault()
              choose(column + move[e.key][0], row + move[e.key][1])
            }}
          />
          <span
            style={{
              left: (100 * (column + 0.5)) / depart.length + '%',
              bottom: (100 * (row + 0.5)) / duration.length + '%',
            }}
          />
        </div>
        <div className="an-x">
          <span>{date(depart[0])}</span>
          <span>出航日</span>
          <span>{date(depart.at(-1)!)}</span>
        </div>
      </div>
      <div className="an-values">
        <span>必要 Δv</span>
        <strong>
          {Number.isFinite(dv[active])
            ? dv[active].toFixed(2) + ' km/s'
            : '航行不可'}
        </strong>
        <div
          className="an-track"
          style={{ background: 'linear-gradient(90deg,' + colorScale + ')' }}
        />
        <div className="an-x">
          <span>{low.toFixed(2)}</span>
          <span>{high.toFixed(2)} 以上</span>
        </div>
        <dl>
          {[
            ['出航日', date(depart[column])],
            ['飛行日数', duration[row] + '日'],
            ['到着日', date(depart[column] + duration[row])],
            [
              '必要な推進技術',
              !Number.isFinite(dv[active])
                ? '―'
                : required < 0
                  ? '上限超過'
                  : 'Lv.' + (required + 1),
            ],
          ].map(([name, v]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <button className="an-action" onClick={() => setActive(best)}>
          最小 Δv の航路を表示
        </button>
      </div>
    </div>
  )
}

function Ancestry({ w }: Snapshot) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { nodes, width, height } = useMemo(() => {
    const all = Object.values(w.factions)
    const nodes = new Map<string, { f: Faction; x: number; y: number }>()
    let leaves = 0,
      depth = 0
    const layout = (f: Faction, d: number): number => {
      depth = Math.max(depth, d)
      const children = all
        .filter((f2) => f2.parentId === f.id)
        .map((c) => layout(c, d + 1))
      const y = children.length
        ? (children[0] + children.at(-1)!) / 2
        : 48 + leaves++ * 92
      nodes.set(f.id, { f, x: 8 + d * 268, y })
      return y
    }
    all.filter((f) => !f.parentId).forEach((f) => layout(f, 0))
    return { nodes, width: depth * 268 + 244, height: leaves * 92 + 8 }
  }, [w])
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext('2d')!
    const scale = Math.min(2, devicePixelRatio, 12000 / Math.max(width, height))
    el.width = width * scale
    el.height = height * scale
    ctx.scale(scale, scale)
    for (const { f, x, y } of nodes.values()) {
      const parent = f.parentId && nodes.get(f.parentId)
      if (!parent) continue
      ctx.strokeStyle = parent.f.color + '94'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(parent.x + 218, parent.y)
      ctx.bezierCurveTo(x - 24, parent.y, x - 24, y, x, y)
      ctx.stroke()
    }
    for (const { f, x, y } of nodes.values()) {
      ctx.fillStyle = '#101e30'
      ctx.strokeStyle = '#293d54'
      ctx.beginPath()
      ctx.roundRect(x, y - 35, 218, 70, 6)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = f.color
      ctx.fillRect(x + 1, y - 25, 3, 50)
      ctx.font = 'bold 15px sans-serif'
      ctx.fillText(f.name, x + 16, y - 4, 198)
      ctx.font = '13px sans-serif'
      ctx.fillStyle = '#a0b5cc'
      ctx.fillText(
        date(f.founded) + (f.parentId ? '　独立' : '　初期勢力'),
        x + 16,
        y + 20,
      )
    }
  }, [nodes, width, height])
  const count = Array.from(nodes.values()).filter((n) => n.f.parentId).length
  return (
    <>
      <div className="an-tools">
        <strong>勢力の系統</strong>
        <span>
          初期勢力 {nodes.size - count}　独立 {count}
        </span>
      </div>
      {!count && (
        <p className="an-note">
          まだ独立した勢力はありません。植民地が独立すると、母国の右側に系統が伸びます。
        </p>
      )}
      <div className="an-scroll">
        <canvas
          ref={canvas}
          style={{ width, height }}
          aria-label="勢力の独立関係"
        >
          {Array.from(nodes.values()).map(({ f }) => (
            <p key={f.id}>
              {f.name}　
              {f.parentId
                ? w.factions[f.parentId].name + 'から独立'
                : '初期勢力'}
            </p>
          ))}
        </canvas>
      </div>
    </>
  )
}
