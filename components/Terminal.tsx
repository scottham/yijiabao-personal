'use client'
import { basisLabel } from '@/lib/market/metrics'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  loadDesk,
  log,
  selectFund,
  setDesk,
  useDesk,
  useText,
  workspace,
  workspaceDefaults,
} from '@/lib/store'
import { dashboard, type Market } from '@/lib/market/api'
import { mean, median, metrics, navBooks, type Quote } from '@/lib/market/metrics'
import { signed, signDir } from '@/lib/format'
import { Sidebar, Toolbox } from './Quotes'
import Toolbar from './Toolbar'
import Grid, { Charts } from './Charts'
import Dialogs from './Dialogs'
import { useReferenceMarket } from '@/lib/charts/data'
import styles from './Terminal.module.css'
import { brand } from '@/lib/brand'
export default function Terminal() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, gcTime: 300000 } },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      <Workspace />
    </QueryClientProvider>
  )
}
function Clock() {
  const [time, set] = useState('--:--:--')
  useEffect(() => {
    const tick = () => set(new Date(Date.now() + 28800000).toISOString().slice(11, 19))
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span id="statusClock" className="sb-clock">
      {time} UTC+8
    </span>
  )
}
function Status({ quotes, stamp }: { quotes: Quote[]; stamp: string }) {
  const { t } = useText(),
    basis = useDesk((s) => s.basis),
    price = basis === 'price',
    field = price ? 'delta' : 'premium',
    available = quotes.filter((q) => q.row),
    rated = available
      .filter((q) => q.values[field] !== null)
      .sort((a, b) => b.values[field]! - a.values[field]!),
    vals = rated.map((q) => q.values[field]!),
    sh = quotes.filter((q) => q.f.exchange === '上交所').length,
    times = new Set(available.map((q) => q.row?.time)),
    time = times.size === 1 ? available[0]?.row?.time : '',
    fallback =
      available.length && available.every((q) => q.row?.fallback === 'archiveLabel')
        ? 'archiveLabel'
        : available.some((q) => q.row?.fallback)
          ? 'cachedLabel'
          : ''
  const summaryLabel = t(price ? 'priceChange' : basisLabel[basis])
  const quoteTime = [stamp, time, fallback && t(fallback)].filter(Boolean).join(' ')
  return (
    <footer className="status-bar">
      <div className="sb-left">
        <button
          className="sb-conn"
          data-action="sources"
          onClick={() => stamp && setDesk({ dialog: 'sources' })}
        >
          <span className="status-dot" data-fallback={!!fallback} />
          <span id="verifiedBadge" title={summaryLabel + ' ' + quoteTime}>
            {stamp ? (
              <>
                <span className="status-metric">{summaryLabel} </span>
                {quoteTime}
              </>
            ) : (
              '—'
            )}
          </span>
        </button>
        <div id="statusSummary" className="sb-summary">
          <span className="sb-item">
            <b>{quotes.length}</b> {t('statEtfs')} ({t('shShort')}
            {sh}/{t('szShort')}
            {quotes.length - sh})
          </span>
          <span className="sb-sep" />
          <span className="sb-item">
            {t(price ? 'advances' : 'statPrem')}{' '}
            <b className="is-up">{vals.filter((x) => signDir(x) > 0).length}</b> ·{' '}
            {t(price ? 'declines' : 'statDisc')}{' '}
            <b className="is-down">{vals.filter((x) => signDir(x) < 0).length}</b>
          </span>
          {vals.length > 0 && (
            <>
              <span className="sb-sep" />
              {[mean(vals), median(vals)].map((v, i) => (
                <span className="sb-item" key={i}>
                  {t(i ? 'statMed' : 'statAvg')}{' '}
                  <b className={i || !signDir(v) ? '' : v > 0 ? 'is-up' : 'is-down'}>
                    {signed(v)}%
                  </b>
                </span>
              ))}
              {[rated[0], rated.at(-1)!].map((q, i) => (
                <button
                  className="sb-chip"
                  data-code={q.f.code}
                  key={i}
                  onClick={() => selectFund(q.f.code)}
                >
                  {t(i ? 'statLo' : 'statHi')} {q.f.code}{' '}
                  <b className={i ? 'is-down' : 'is-up'}>{signed(q.values[field]!)}%</b>
                </button>
              ))}
            </>
          )}
        </div>
      </div>
      <div className="sb-right">
        <Clock />
      </div>
    </footer>
  )
}
function Split({ vertical = false, hidden }: { vertical?: boolean; hidden: boolean }) {
  const { t } = useText()
  const key = vertical ? 'sidebarWidth' : 'toolboxHeight'
  const [min, max] = vertical ? [136, 640] : [100, 640]
  const value = useDesk((s) => s.workspace[key])
  const pos = useRef(0)
  const size = (el: HTMLElement) => {
    const node = el.parentElement!.querySelector<HTMLElement>(
      vertical ? '#leftRail' : '#toolboxDock',
    )!
    return vertical ? node.offsetWidth : node.offsetHeight
  }
  function resize(el: HTMLElement, next: number) {
    const limit = vertical ? window.innerWidth - 452 : el.parentElement!.clientHeight - 218
    workspace({ [key]: Math.round(Math.max(min, Math.min(max, limit, next))) })
  }
  return (
    <div
      id={vertical ? 'vSplit' : 'hSplit'}
      className={vertical ? 'v-splitter' : 'h-splitter'}
      hidden={hidden}
      role="separator"
      tabIndex={0}
      title={t('resizeDock')}
      aria-label={t(vertical ? 'marketWatch' : 'custTbPane')}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onDoubleClick={() => workspace({ [key]: workspaceDefaults[key] })}
      onKeyDown={(e) => {
        const keys = vertical ? ['ArrowLeft', 'ArrowRight'] : ['ArrowDown', 'ArrowUp']
        if (!keys.includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        resize(e.currentTarget, size(e.currentTarget) + (keys[0] === e.key ? -12 : 12))
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        pos.current = size(e.currentTarget) - (vertical ? e.clientX : -e.clientY)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        resize(e.currentTarget, pos.current + (vertical ? e.clientX : -e.clientY))
      }}
    />
  )
}
function useKeyboard() {
  useEffect(() => {
    loadDesk()
    const onResize = () => {
      const compact = window.innerWidth <= 900
      setDesk(compact ? { compact, active: 0 } : { compact })
    }
    const onKey = (e: KeyboardEvent) => {
      const s = useDesk.getState()
      if (s.dialog) return
      if (e.key === 'Escape' && s.expanded) {
        setDesk({ expanded: false })
        return
      }
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      if (e.key === '/') {
        e.preventDefault()
        const id = s.workspace.showMarketWatch ? 'mwSearch' : 'search'
        if (s.compact) setDesk({ mobile: id === 'mwSearch' ? 'mw' : 'toolbox' })
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>('#' + id)
          input?.focus()
          input?.select()
        })
        return
      }
      if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
      const rows = [...document.querySelectorAll<HTMLElement>('[data-mw-code]')]
      if (!rows.length) return
      e.preventDefault()
      const i = rows.findIndex((r) => r.dataset.mwCode === s.prefs.panes[s.active].code)
      const row = rows[i < 0 ? 0 : (rows.length + i + (e.key === 'ArrowUp' ? -1 : 1)) % rows.length]
      selectFund(row.dataset.mwCode!)
      row.scrollIntoView({ block: 'nearest' })
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('keydown', onKey)
    }
  }, [])
}
const empty: Market = { funds: [], dates: [], verifiedOn: '' }
function Workspace() {
  useKeyboard()
  const { t, zh } = useText(),
    {
      ready,
      workspace: w,
      mobile,
      prefs,
      basis,
      asOf,
      watch,
      benchmark,
      favorites,
      toast,
    } = useDesk()
  const [charts] = useState(() => new Charts()),
    client = useQueryClient()
  const {
    data = empty,
    isError,
    isFetching,
  } = useQuery({ queryKey: ['dashboard'], queryFn: dashboard, staleTime: Infinity, enabled: ready })
  const { funds, verifiedOn } = data
  useEffect(() => {
    if (!funds.length) return
    const panes = useDesk.getState().prefs.panes
    if (panes.some((p) => p.metric !== 'formula' && !funds.some((f) => f.code === p.code))) {
      const next = panes.map((p) =>
        p.metric === 'formula' || funds.some((f) => f.code === p.code)
          ? p
          : { ...p, code: funds[0].code },
      )
      setDesk({ prefs: { ...useDesk.getState().prefs, panes: next } })
    }
  }, [funds])
  const reference = useReferenceMarket(funds, basis !== 'nav', basis === 'price')
  const nav = useMemo(() => navBooks(funds), [funds])
  const { books, dates } = basis !== 'nav' ? reference : { books: nav, dates: data.dates }
  const day = asOf || dates[0] || ''
  const all = useMemo(
    () => metrics(funds, day, books, basis === 'price'),
    [funds, day, books, basis],
  )
  const subset = useMemo(
    () =>
      funds.filter(
        (f) =>
          (!watch || favorites.includes(f.code)) &&
          (benchmark === 'all' || benchmark === f.benchmark),
      ),
    [funds, watch, favorites, benchmark],
  )
  const quotes = all.filter((q) => subset.includes(q.f))
  const retry = useCallback(() => {
    void client.refetchQueries({
      type: 'active',
      predicate: (q) => q.queryKey[0] === 'live' || q.state.status === 'error',
    })
  }, [client])
  const sync = () => window.location.reload()
  useEffect(() => {
    if (verifiedOn) log('initOk', { n: funds.length, date: verifiedOn })
  }, [verifiedOn, funds.length])
  useEffect(() => {
    const root = document.documentElement
    root.lang = zh ? 'zh-CN' : 'en'
    root.dataset.theme = prefs.theme
    root.dataset.palette = prefs.palette
    root.dataset.mobileTab = mobile
  }, [mobile, prefs.palette, prefs.theme, zh])
  const controls = { funds: subset.length ? subset : funds, dates, day, charts, books }
  return (
    <>
      <title>{ready ? t('pageTitle') : `${brand.zh} · ${brand.en} (${brand.short})`}</title>
      <div
        className="terminal-shell"
        style={
          {
            '--sidebar-w': w.sidebarWidth + 'px',
            '--toolbox-h': w.toolboxHeight + 'px',
          } as React.CSSProperties
        }
      >
        <Toolbar {...controls} busy={isFetching} sync={sync} failed={isError} />
        <main id="workspace" className="term-body">
          <Sidebar {...{ quotes, funds, day }} />
          <Split vertical hidden={!w.showMarketWatch && !w.showNavigator} />
          <div className="center-col">
            {isError ? (
              <button className={'chart-stage ' + styles.message} onClick={sync}>
                {t('loadFailed')} · {t('retry')}
              </button>
            ) : !ready || !funds.length ? (
              <div className={'chart-stage ' + styles.message} role="status">
                {t('loading')}…
              </div>
            ) : (
              <Grid charts={charts} funds={funds} retry={retry} />
            )}
            <Split hidden={!w.showToolbox} />
            <Toolbox {...{ quotes, all, day }} />
          </div>
        </main>
        <nav className="mobile-nav" aria-label="Mobile Navigation">
          {['chart', 'mw', 'toolbox'].map((k, i) => (
            <button
              key={k}
              className={mobile === k ? 'selected' : ''}
              aria-pressed={mobile === k}
              data-mobile-tab={k}
              onClick={() => setDesk({ mobile: k })}
            >
              {t(['navChart', 'navMw', 'navToolbox'][i])}
            </button>
          ))}
        </nav>
        <Status quotes={quotes} stamp={day} />
      </div>
      <Dialogs {...controls} all={funds} />
      <div id="toast" className={toast ? 'show' : ''} role="status" aria-live="polite">
        {toast && t(toast.key, toast.vars)}
      </div>
    </>
  )
}
