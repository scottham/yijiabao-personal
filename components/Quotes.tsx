import { visibleColumns } from '@/lib/market/columns'
import { useState } from 'react'
import {
  favorite,
  log,
  preferences,
  selectFund,
  setDesk,
  updatePane,
  useDesk,
  useText,
  paneCount,
  workspace,
} from '@/lib/store'
import { basisMetric, basisLabel, type Quote, type Basis } from '@/lib/market/metrics'
import type { Fund } from '@/lib/market/types'
import { FUND_EN } from '@/lib/locale'
import { num, signed, signDir } from '@/lib/format'
import Icon from './Icon'
import { Divider } from './PaneControls'
import { brand } from '@/lib/brand'
export function columnLabel(id: string, basis: Basis) {
  switch (id) {
    case 'fav':
      return 'favCol'
    case 'market':
      return 'exchange'
    case 'date':
      return basis === 'nav' ? 'valDate' : 'tradeTime'
    case 'delta':
      return basis === 'price' ? 'priceChange' : 'delta'
    case 'rate':
    case 'premium':
      return basisLabel[basis]
    case 'nav':
      return basis === 'iopv' ? 'iopv' : 'nav'
    case 'price':
    case 'close':
      return basis === 'nav' ? 'price' : 'metricPrice'
    default:
      return id
  }
}
function BasisSwitch() {
  const { t } = useText()
  const basis = useDesk((s) => s.basis)
  function change(next: Basis) {
    if (next === basis) return
    setDesk({ basis: next, asOf: '' })
    const { prefs, compact, active } = useDesk.getState()
    const index = prefs.panes
      .slice(0, compact ? 1 : paneCount(prefs.layout))
      .findIndex((p) => p.metric === basisMetric[next] && p.code === prefs.panes[active].code)
    if (index >= 0) setDesk({ active: index })
    else if (prefs.panes[active].metric !== 'formula')
      updatePane({ metric: basisMetric[next], period: 'day', cutoff: '', range: -1 })
  }
  return (
    <>
      <select
        className="basis-select"
        aria-label={t('quoteMetric')}
        value={basis}
        onChange={(e) => change(e.target.value as Basis)}
      >
        {(['iopv', 'nav', 'price'] as const).map((k) => (
          <option key={k} value={k}>
            {t(basisLabel[k])}
          </option>
        ))}
      </select>
      <div className="mini-seg basis-switch" role="group" aria-label={t('quoteMetric')}>
        {(['iopv', 'nav', 'price'] as const).map((key) => (
          <button
            key={key}
            data-basis={key}
            aria-pressed={basis === key}
            className={basis === key ? 'selected' : ''}
            title={t(
              key === 'price'
                ? 'srcSpecPriceVal'
                : key === 'iopv'
                  ? 'srcFormulaMin'
                  : 'srcFormulaClose',
            )}
            onClick={() => change(key)}
          >
            {t(basisLabel[key])}
          </button>
        ))}
      </div>
    </>
  )
}
const keyOf = (id: string) =>
  (id === 'rate'
    ? 'premium'
    : id === 'close'
      ? 'price'
      : id === 'nav'
        ? 'reference'
        : id) as keyof Quote['values']
function useRows(quotes: Quote[], mw: boolean, cols: string[]) {
  const { label, benchLabel, exFull, fundShort } = useText(),
    venue = useDesk((s) => s.venue),
    price = useDesk((s) => s.basis === 'price'),
    tier = useDesk((s) => (mw || price ? 'all' : s.tier))
  const query = useDesk((s) => (mw ? s.mwSearch : s.search))
    .trim()
    .toLowerCase()
  const [sorting, setSort] = useState<{ key: string; dir: number; price: boolean }>()
  const primary = price ? (mw ? 'price' : 'close') : mw ? 'premium' : 'rate'
  const sort =
    sorting?.price === price && (sorting.key === 'code' || cols.includes(sorting.key))
      ? sorting
      : { key: primary, dir: -1 }
  const list = quotes
    .filter(({ f, values: { premium: v } }) => {
      if (venue !== 'all' && venue !== f.exchange) return false
      if (
        tier !== 'all' &&
        (v === null ||
          (tier === 'high' ? v < 5 : tier === 'mid' ? v >= 5 || signDir(v) < 0 : signDir(v) >= 0))
      )
        return false
      return (
        !query ||
        [
          f.code,
          f.name,
          label(f),
          fundShort(f),
          f.shortName,
          FUND_EN[f.code]?.[0],
          FUND_EN[f.code]?.[1],
          f.manager,
          f.exchange,
          exFull(f.exchange),
          f.benchmark,
          benchLabel(f.benchmark),
        ]
          .join(' ')
          .toLowerCase()
          .includes(query)
      )
    })
    .sort((a, b) => {
      const byCode = a.f.code.localeCompare(b.f.code)
      if (sort.key === 'code') return sort.dir * byCode
      const key = keyOf(sort.key),
        x = a.values[key],
        y = b.values[key]
      return x === null ? (y === null ? byCode : 1) : y === null ? -1 : sort.dir * (x - y) || byCode
    })
  return {
    list,
    sort,
    toggle: (key: string) =>
      setSort({ price, key, dir: sort.key === key ? -sort.dir : key === 'code' ? 1 : -1 }),
  }
}
function Spark({ q }: { q: Quote }) {
  const data = q.history,
    lo = Math.min(...data),
    hi = Math.max(...data)
  if (data.length < 2) return null
  const y = (v: number) => (hi === lo ? 9 : 16 - (14 * (v - lo)) / (hi - lo)),
    dir = signDir(q.values.premium === null ? (q.values.delta ?? 0) : data.at(-1)!)
  return (
    <svg
      width="64"
      height="18"
      data-spark={q.f.code}
      style={{ verticalAlign: 'middle' }}
      aria-hidden="true"
    >
      {lo < 0 && hi > 0 && (
        <line x1="0" x2="64" y1={y(0)} y2={y(0)} stroke="#475569" strokeDasharray="2 2" />
      )}
      <polyline
        fill="none"
        strokeWidth="1.4"
        strokeLinejoin="round"
        stroke={dir < 0 ? 'var(--down)' : dir > 0 ? 'var(--up)' : '#64748b'}
        points={data.map((v, i) => 1 + (62 * i) / (data.length - 1) + ',' + y(v)).join(' ')}
      />
    </svg>
  )
}
function Table({
  mw = false,
  day,
  cols,
  list,
  sort,
  toggle,
}: { mw?: boolean; day: string; cols: string[] } & ReturnType<typeof useRows>) {
  const { t, label, exShort, fundShort, benchLabel } = useText(),
    basis = useDesk((s) => s.basis),
    favorites = useDesk((s) => s.favorites),
    selected = useDesk((s) => s.prefs.panes[s.active].code)
  const ids = [
    ...(cols.includes('fav') ? ['fav'] : []),
    'code',
    ...cols.filter((id) => id !== 'fav'),
  ]
  function head(id: string) {
    const active = sort.key === id
    const title =
      id === 'code'
        ? t(mw ? 'symbol' : 'symbolFull')
        : id === 'fav'
          ? '★'
          : mw && id === 'delta'
            ? t(basis === 'price' ? 'dayPctShort' : 'changeShort')
            : t(columnLabel(id, basis))
    const fixed = ['fav', 'market', 'benchmark', 'spark', 'date'].includes(id)
    return (
      <th
        key={id}
        className={
          id === 'code' ? (mw ? 'mw-sym' : '') : fixed ? (id === 'fav' ? 'favcol' : '') : 'num'
        }
        aria-sort={active ? (sort.dir < 0 ? 'descending' : 'ascending') : undefined}
      >
        {fixed ? (
          title
        ) : (
          <button
            className={
              mw ? 'mw-sort' + (active ? ' on' : '') : 'sort' + (active ? ' active-sort' : '')
            }
            title={id === 'delta' ? t(columnLabel(id, basis)) : undefined}
            data-sort={!mw ? id : undefined}
            data-mw-sort={mw ? id : undefined}
            onClick={() => toggle(id)}
          >
            {title}
            {active && (sort.dir < 0 ? '↓' : '↑')}
          </button>
        )}
      </th>
    )
  }
  function cell(q: Quote, id: string) {
    const { f, row, values } = q,
      star = favorites.includes(f.code)
    if (id === 'fav')
      return (
        <td key={id} className="fav-cell">
          <button
            className={'fav' + (star ? ' active' : '')}
            aria-label={t(star ? 'removeWatch' : 'addWatch')}
            data-fav={f.code}
            onClick={(e) => {
              e.stopPropagation()
              favorite(f.code)
            }}
          >
            <Icon name="star" />
          </button>
        </td>
      )
    if (id === 'code')
      return mw ? (
        <td key={id} className="mw-sym">
          <span className="mw-code-row">
            {star && <i className="mw-star">★</i>}
            <b>{f.code}</b>
            <span className="mw-ex">{exShort(f.exchange)}</span>
          </span>
          <span className="mw-name" title={label(f)}>
            {fundShort(f)}
          </span>
        </td>
      ) : (
        <td key={id}>
          <span className="tb-sym">
            <b>{f.code}</b> {label(f)}
          </span>
        </td>
      )
    if (id === 'market')
      return (
        <td key={id}>
          <span className={'market-tag ' + (f.exchange === '上交所' ? 'sh' : 'sz')}>
            {exShort(f.exchange)}
          </span>
        </td>
      )
    if (id === 'benchmark')
      return (
        <td key={id} className="muted">
          {benchLabel(f.benchmark)}
        </td>
      )
    if (id === 'date')
      return (
        <td key={id} className="num date-cell">
          {row
            ? [row.date, row.time, row.fallback && t(row.fallback)].filter(Boolean).join(' ')
            : t(day < f.listingDate ? 'unlisted' : 'noPair')}
        </td>
      )
    if (id === 'spark')
      return (
        <td key={id} className="spark-cell">
          <Spark q={q} />
        </td>
      )
    const key = keyOf(id),
      v = values[key]
    if (v == null)
      return (
        <td key={id} className="num muted">
          {q.split && key === 'delta' ? t('splitDay') : '—'}
        </td>
      )
    const dir = signDir(v),
      color = dir > 0 ? 'is-up' : dir < 0 ? 'is-down' : 'muted'
    let value: React.ReactNode = signed(v),
      cls = 'muted'
    switch (key) {
      case 'prevClose':
      case 'price':
        value = num(v, 3)
        cls = ''
        break
      case 'reference':
        value = num(v, 4)
        break
      case 'premium':
        value = mw ? (
          <b className={color}>{signed(v)}%</b>
        ) : (
          <span className={'rate-pill ' + (dir < 0 ? 'neg' : dir === 0 ? 'neutral' : '')}>
            {signed(v)}%
          </span>
        )
        cls = ''
        break
      case 'delta':
        value = signed(v) + (basis === 'price' ? '%' : mw ? '' : 'pp')
        cls = color
        break
      case 'avg20':
        value = basis === 'price' ? num(v, 3) : signed(v) + '%'
        break
      case 'zscore':
        cls = Math.abs(v) >= 1.5 ? color : 'muted'
        break
      case 'pct1y':
        value = mw ? (
          num(v, 0) + '%'
        ) : (
          <>
            <span className="pct-gauge">
              <i
                style={{ width: Math.round(v) + '%' }}
                className={v >= 80 ? 'hi' : v <= 25 ? 'lo' : ''}
              />
            </span>
            <span className="pct-num">{num(v, 0)}%</span>
          </>
        )
        cls = mw ? (v >= 85 ? 'is-up' : v <= 20 ? 'is-down' : 'muted') : ''
        break
      case 'spread':
        value = !mw && v === 0 ? t('baseLow') : '+' + num(v, 2) + (mw ? '' : 'pp')
        cls = v >= 2 ? 'is-up' : 'muted'
    }
    return (
      <td key={id} className={'num ' + cls}>
        {value}
      </td>
    )
  }
  return (
    <table className={mw ? 'mw-table' : 'dense-table'} data-quote={basis}>
      <thead id={mw ? 'mwHead' : 'tbHead'}>
        <tr>{ids.map(head)}</tr>
      </thead>
      <tbody id={mw ? 'mwBody' : 'fundRows'}>
        {list.map((q) => (
          <tr
            key={q.f.code}
            className={selected === q.f.code ? (mw ? 'active' : 'active-row') : ''}
            title={
              q.row
                ? [
                    t(basisLabel[basis]),
                    q.row.date,
                    q.row.time,
                    q.row.fallback && t(q.row.fallback),
                  ]
                    .filter(Boolean)
                    .join(' ')
                : undefined
            }
            data-mw-code={mw ? q.f.code : undefined}
            data-row-code={mw ? undefined : q.f.code}
            onClick={() => selectFund(q.f.code)}
          >
            {ids.map((id) => cell(q, id))}
          </tr>
        ))}
        {!list.length && (
          <tr>
            <td colSpan={ids.length} className="empty-cell">
              {t('noMatch')}{' '}
              <button
                className="link-btn"
                id={mw ? undefined : 'clearFilters'}
                onClick={() =>
                  setDesk({
                    search: '',
                    mwSearch: '',
                    tier: 'all',
                    venue: 'all',
                    benchmark: 'all',
                    watch: false,
                  })
                }
              >
                {t('resetFilter')}
              </button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  )
}
function Search({ mw = false }: { mw?: boolean }) {
  const { t } = useText(),
    value = useDesk((s) => (mw ? s.mwSearch : s.search))
  return (
    <label className={'mw-search' + (mw ? '' : ' tb-search')}>
      <Icon name="search" />
      <input
        type="search"
        id={mw ? 'mwSearch' : 'search'}
        aria-label={mw ? 'Search' : 'Filter'}
        value={value}
        placeholder={t(mw ? 'searchSym' : 'searchTbl')}
        onChange={(e) => setDesk(mw ? { mwSearch: e.target.value } : { search: e.target.value })}
      />
    </label>
  )
}
export function Sidebar({ quotes, funds, day }: { quotes: Quote[]; funds: Fund[]; day: string }) {
  const { t, benchLabel } = useText(),
    { workspace: w, prefs, venue, benchmark, watch, favorites, compact, basis } = useDesk()
  const key = basis === 'price' ? 'mwPriceCols' : 'mwCols'
  const cols = visibleColumns(key, w[key])
  const rows = useRows(quotes, true, cols)
  return (
    <aside
      id="leftRail"
      className="left-rail"
      style={{ '--marketShare': w.marketShare + '%' } as React.CSSProperties}
      hidden={!w.showMarketWatch && !w.showNavigator && !compact}
      aria-label="Market Watch & Navigator"
    >
      <section id="mwPane" className="dock-pane mw-pane" hidden={!w.showMarketWatch && !compact}>
        <div className="dock-head">
          <span className="dock-title">
            {t('marketWatch')} <em id="mwCount">{rows.list.length}</em>
          </span>
          <div className="dock-ops">
            <button
              className="dock-btn"
              title={t('tipCustomize')}
              onClick={() => setDesk({ dialog: 'customize' })}
            >
              <Icon name="columns" />
            </button>
            <button
              className="dock-btn hide-sm"
              id="closeMwPane"
              aria-label="Close"
              onClick={() => workspace({ showMarketWatch: false })}
            >
              <Icon name="x" />
            </button>
          </div>
        </div>
        <BasisSwitch />
        <div className="mw-tools">
          <div className="mini-seg" role="group" aria-label="Exchange">
            {['all', '上交所', '深交所'].map((v, i) => (
              <button
                key={v}
                data-ex={v}
                className={venue === v ? 'selected' : ''}
                onClick={() => setDesk({ venue: v })}
              >
                {t(['allShort', 'shShort', 'szShort'][i])}
              </button>
            ))}
          </div>
          <Search mw />
        </div>
        <div className="mw-scroll">
          <Table mw day={day} cols={cols} {...rows} />
        </div>
      </section>
      {!compact && w.showMarketWatch && w.showNavigator && (
        <Divider vertical={false} field="marketShare" min={25} max={85} value={w.marketShare} />
      )}
      <section id="navPane" className="dock-pane nav-pane" hidden={!w.showNavigator}>
        <div className="dock-head">
          <span className="dock-title">{t('navigator')}</span>
          <div className="dock-ops">
            <button
              className="dock-btn"
              id="toggleThemeBtn"
              aria-label="Theme"
              onClick={() => preferences({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
            >
              ◐
            </button>
            <button
              className="dock-btn"
              id="closeNavPane"
              aria-label="Close"
              onClick={() => workspace({ showNavigator: false })}
            >
              <Icon name="x" />
            </button>
          </div>
        </div>
        <div id="navTree" className="nav-tree">
          <details open className="nav-folder">
            <summary>
              <Icon name="folder" />
              <span>
                {t('navGroupBench')} ({funds.length})
              </span>
            </summary>
            {['all', ...new Set(funds.map((f) => f.benchmark))].map((b) => (
              <button
                key={b}
                className={'tree-item' + (!watch && benchmark === b ? ' active' : '')}
                data-nav-bench={b}
                onClick={() => setDesk({ watch: false, benchmark: b })}
              >
                <span>{b === 'all' ? t('navAllEtfs') : benchLabel(b)}</span>
                <em>{funds.filter((f) => b === 'all' || f.benchmark === b).length}</em>
              </button>
            ))}
            <button
              className={'tree-item' + (watch ? ' active' : '')}
              data-tab="watch"
              onClick={() => setDesk({ watch: true, benchmark: 'all' })}
            >
              <span>{t('navWatch')}</span>
              <em>{favorites.length}</em>
            </button>
          </details>
          <details open className="nav-folder">
            <summary>
              <Icon name="sliders" />
              <span>{t('navGroupStudy')}</span>
            </summary>
            {(['MA', 'EMA', 'BOLL'] as const).map((s) => (
              <button
                key={s}
                data-study-nav={s}
                className={'tree-item' + (prefs.study === s ? ' active' : '')}
                onClick={() => preferences({ study: prefs.study === s ? '' : s })}
              >
                <span>
                  {s} ({s === 'BOLL' ? '20, 2' : prefs.periods.join('/')})
                </span>
                <em>{prefs.study === s ? 'ON' : ''}</em>
              </button>
            ))}
            <button
              className={'tree-item' + (prefs.volume ? ' active' : '')}
              data-vol-nav="1"
              onClick={() => preferences({ volume: !prefs.volume })}
            >
              <span>
                {t('priceActivity')} · {prefs.activity === 'volume' ? 'VOL' : 'AMT'}
              </span>
              <em>{prefs.volume ? 'ON' : ''}</em>
            </button>
          </details>
          <details open className="nav-folder">
            <summary>
              <Icon name="grid" />
              <span>{t('navGroupTools')}</span>
            </summary>
            <button
              className="tree-item"
              data-tb-jump="matrix"
              onClick={() => {
                workspace({ toolboxTab: 'matrix', showToolbox: true })
                setDesk({ mobile: 'toolbox' })
              }}
            >
              <span>{t('navMatrix')}</span>
            </button>
            {(['customize', 'sources'] as const).map((d) => (
              <button
                key={d}
                className="tree-item"
                data-action={d}
                onClick={() => setDesk({ dialog: d })}
              >
                <span>{t(d === 'sources' ? 'navSources' : 'navCustomize')}</span>
              </button>
            ))}
          </details>
        </div>
      </section>
    </aside>
  )
}

function Matrix({ all, day }: { all: Quote[]; day: string }) {
  const { label, t, fundShort, benchLabel } = useText()
  const { basis, asOf, benchmark, active, prefs } = useDesk()
  const [selection, select] = useState('')
  const groups = new Map<string, Quote[]>()
  for (const q of all) {
    const key = q.f.benchmark
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(q)
  }
  const options = [...groups.keys()].filter((key) => groups.get(key)!.length >= 2)
  const current = all.find((q) => q.f.code === prefs.panes[active]?.code)?.f.benchmark
  const group = [selection, benchmark, current].find((b) => b && options.includes(b)) ?? options[0]
  if (basis === 'price') return <div className="empty-cell">{t('matrixNeedsPremium')}</div>
  const peers = (groups.get(group) ?? [])
    .filter((q) => q.row)
    .sort((a, b) => b.values.premium! - a.values.premium!)
  function compare(a: string, b: string) {
    const metric = basis === 'nav' ? ('nav' as const) : ('premium' as const)
    const panes = useDesk.getState().prefs.panes.map((p, i) =>
      i > 1
        ? p
        : {
            ...p,
            metric,
            period: 'day' as const,
            view: undefined,
            range: -1,
            cutoff: asOf,
            code: i === 0 ? a : b,
          },
    )
    setDesk({ active: 0, mobile: 'chart', benchmark: 'all', watch: false })
    preferences({ layout: '2x1', panes })
    log('pairLoaded', { a, b }, true)
  }
  return (
    <>
      <div className="matrix-bar">
        <select aria-label={t('benchmark')} value={group} onChange={(e) => select(e.target.value)}>
          {options.map((b) => (
            <option key={b} value={b}>
              {benchLabel(b)}
            </option>
          ))}
        </select>
        <span>
          {t(basisLabel[basis])} · {t('matBar', { date: day })}
        </span>
      </div>
      {peers.length < 2 ? (
        <div className="empty-cell">{t('matEmpty')}</div>
      ) : (
        <div className="matrix-scroll">
          <table className="spread-matrix">
            <thead>
              <tr>
                <th className="mat-corner">{t('matCorner')}</th>
                {peers.map((q) => (
                  <th key={q.f.code} title={label(q.f)}>
                    {q.f.code}
                    <small>{signed(q.values.premium!)}%</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {peers.map((a) => (
                <tr key={a.f.code}>
                  <th>
                    {a.f.code}{' '}
                    <small>
                      {fundShort(a.f)
                        .replace(/纳指100|标普500| NDX$| S&P 500$/g, '')
                        .trim()}
                    </small>
                  </th>
                  {peers.map((b) => {
                    const v = a.values.premium! - b.values.premium!,
                      d = signDir(v)
                    return a === b ? (
                      <td key={b.f.code} className="mat-diag">
                        —
                      </td>
                    ) : (
                      <td
                        key={b.f.code}
                        className={d > 0 ? 'mat-pos' : d < 0 ? 'mat-neg' : 'mat-zero'}
                        style={
                          {
                            '--alpha': 0.08 + 0.34 * Math.min(1, Math.abs(v) / 4),
                          } as React.CSSProperties
                        }
                        data-pair-a={a.f.code}
                        data-pair-b={b.f.code}
                        title={t('matTip', { a: a.f.code, b: b.f.code, diff: signed(v) })}
                        onClick={() => compare(a.f.code, b.f.code)}
                      >
                        {signed(v)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
export function Toolbox({ quotes, all, day }: { quotes: Quote[]; all: Quote[]; day: string }) {
  const { t, label, benchLabel, exFull } = useText(),
    { workspace: w, logs, tier, compact, basis, benchmark } = useDesk(),
    key = basis === 'price' ? 'tbPriceCols' : 'tbCols',
    cols = visibleColumns(key, w[key]),
    rows = useRows(quotes, false, cols),
    tab = w.toolboxTab
  function download() {
    const columns =
      basis === 'price'
        ? ['close', 'prevClose', 'delta', 'avg20']
        : ['close', 'nav', 'rate', 'delta', 'avg20', 'pct1y', 'zscore', 'spread']
    const hdr = [
      columnLabel('date', basis),
      'symbol',
      'symbolFull',
      'benchmark',
      'exchange',
      ...columns.map((id) => columnLabel(id, basis)),
    ].map((k) => t(k))
    const values = rows.list
      .filter((q) => q.row)
      .map(({ f, row, values: v }) => [
        [day, row?.time].filter(Boolean).join(' '),
        f.code,
        label(f),
        benchLabel(f.benchmark),
        exFull(f.exchange),
        ...columns.map((id) => {
          const n = v[keyOf(id)]
          return n === null
            ? ''
            : num(
                n,
                id === 'close' || id === 'prevClose'
                  ? 3
                  : id === 'pct1y'
                    ? 1
                    : id === 'zscore'
                      ? 2
                      : 4,
              )
        }),
      ])
    const csv = [hdr, ...values]
      .map((line) => line.map((s) => '"' + s.replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' }))
    a.download = `${brand.short}-${day}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    log('exported', { n: values.length }, true)
  }
  return (
    <section
      id="toolboxDock"
      className="toolbox-dock"
      aria-label="Toolbox"
      hidden={!w.showToolbox && !compact}
    >
      <div className="toolbox-bar">
        <div className="toolbox-tabs" role="tablist">
          {['table', 'matrix', 'journal'].map((k, i) => (
            <button
              key={k}
              role="tab"
              data-tb-tab={k}
              aria-pressed={tab === k}
              aria-selected={tab === k}
              className={tab === k ? 'selected' : ''}
              onClick={() => workspace({ toolboxTab: k })}
            >
              {t(['tabScreener', 'tabMatrix', 'tabJournal'][i])}{' '}
              {i === 0 && <em id="fundCount">{rows.list.length}</em>}
            </button>
          ))}
        </div>
        {tab !== 'journal' && <BasisSwitch />}
        <div id="tbTableTools" className="tb-table-tools" hidden={tab !== 'table'}>
          <div
            className="mini-seg"
            hidden={basis === 'price'}
            role="group"
            aria-label={t('premiumCol')}
          >
            {['all', 'high', 'mid', 'discount'].map((k, i) => (
              <button
                key={k}
                data-tier={k}
                className={tier === k ? 'selected' : ''}
                onClick={() => setDesk({ tier: k })}
              >
                {t(['tierAll', 'tierHigh', 'tierMid', 'tierDisc'][i])}
              </button>
            ))}
          </div>
          <Search />
          <button
            className="tb-mini-btn"
            data-action="customize"
            title={t('tipCustomize')}
            onClick={() => setDesk({ dialog: 'customize' })}
          >
            <Icon name="columns" />
            <span>{t('colConfig')}</span>
          </button>
          <button
            className="tb-mini-btn"
            id="export"
            disabled={!rows.list.some((q) => q.row)}
            onClick={download}
          >
            <Icon name="download" />
            CSV
          </button>
        </div>
        <button
          className="dock-btn hide-sm"
          id="closeToolboxPane"
          aria-label="Close"
          onClick={() => workspace({ showToolbox: false })}
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="toolbox-content">
        <div id="tbTableWrap" className="table-scroll" hidden={tab !== 'table'}>
          <Table {...rows} day={day} cols={cols} />
        </div>
        {tab === 'matrix' && (
          <div id="tbMatrixWrap">
            <Matrix key={benchmark} all={all} day={day} />
          </div>
        )}
        {tab === 'journal' && (
          <div id="tbJournalWrap">
            <div className="journal-list">
              {logs.map((l, i) => (
                <div key={i} className="journal-row">
                  <span className="j-time">{l.stamp}</span>
                  <span className="j-lvl">{l.level}</span>
                  <span className="j-msg">{t(l.key, l.vars)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
