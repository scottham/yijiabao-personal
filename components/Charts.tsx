import { hasPeers } from '@/lib/market/context'
import { createPortal } from 'react-dom'
import { memo, useLayoutEffect, useEffect, useRef, useState, useMemo } from 'react'
import { presets, basicMetrics, derivedMetrics, formulaNameKey } from '@/lib/market/formula'
import { useBars } from '@/lib/charts/data'
import { Plot } from '@/lib/charts/plot'
import { type TimeWindow, windowBounds, windowLabel } from '@/lib/charts/window'
import { Grip, Divider } from './PaneControls'
import { fromDay } from '@/lib/market/study'
import type { Fund, Metric, Period } from '@/lib/market/types'
import {
  useDesk,
  usePreset,
  useText,
  updatePane,
  preferences,
  selectFund,
  returnToPreset,
  setDesk,
  layout,
  periodName,
  period,
  isDaily,
  dailyOnly,
  favorite,
  paneCount,
  changeCount,
  syncWindow,
} from '@/lib/store'
import Icon from './Icon'

export class Charts {
  plots = new Map<number, Plot>()
  windows = new Map<number, TimeWindow>()
  dates = new Map<number, string[]>()
  get active() {
    return this.plots.get(useDesk.getState().active)
  }
}
interface Props {
  charts: Charts
  index: number
  funds: Fund[]
  retry: () => void
}
function parsePeriod(value: string): Period {
  return value === 'day' || value === 'month' ? value : Number(value)
}
const ChartPane = memo(function ChartPane({ charts, index, funds, retry }: Props) {
  const prefs = useDesk((s) => s.prefs),
    saved = prefs.panes[index],
    comparable = hasPeers(saved.code, funds),
    p = useMemo(
      () =>
        saved.metric === 'peerGap' && !comparable
          ? { ...saved, metric: 'percentile' as const }
          : saved,
      [saved, comparable],
    ),
    active = useDesk((s) => s.active === index),
    lang = useDesk((s) => s.lang),
    star = useDesk((s) => s.favorites.includes(p.code))
  const { t, fundShort } = useText(),
    f = funds.find((x) => x.code === p.code) ?? funds[index % funds.length]
  const root = useRef<HTMLDivElement>(null),
    daily = isDaily(p.period)
  const [extra, setExtra] = useState(0)
  const custom = p.metric === 'formula'
  const {
    bars,
    dates,
    sources,
    inputs,
    error,
    missing,
    formula,
    older,
    pending,
    failed,
    fallback,
  } = useBars(funds, p, extra + (Number(p.period) >= 15 ? 4000 : 2000))
  const nameKey = custom ? formulaNameKey(formula) : undefined
  const title = formula.name || (nameKey ? t(nameKey) : formula.expression)
  const [range, setRange] = useState('')
  const [view, setView] = useState<TimeWindow>()
  const [preset, setPreset] = useState<number | null>(null)
  const compact = useDesk((s) => s.compact)
  const multi = !compact && paneCount(prefs.layout) > 1
  const plotRef = useRef<Plot | null>(null)
  const bounds = useMemo(() => (p.view ? windowBounds(bars, p.view) : undefined), [bars, p.view])
  const hasData = bars.length > 0 && bounds !== null
  useEffect(() => {
    if (view && hasData) charts.windows.set(index, view)
    if (usePreset.getState().values[index] !== preset)
      usePreset.setState((s) => ({ values: { ...s.values, [index]: preset } }))
    return () => {
      charts.windows.delete(index)
    }
  }, [charts, index, view, hasData, preset])
  useEffect(() => {
    if (!custom && f.code !== p.code) updatePane({ code: f.code }, index)
  }, [f.code, p.code, index, custom])
  useEffect(() => {
    setExtra(0)
  }, [p.period, p.code, p.cutoff])
  useEffect(() => {
    charts.dates.set(index, dates)
    return () => {
      charts.dates.delete(index)
    }
  }, [charts, index, dates])
  useEffect(() => {
    const plot = new Plot(root.current!, {
      crosshair: (time) =>
        charts.plots.forEach((other) => {
          if (other !== plot) other.setExternalCrosshair(time)
        }),
      range: (label, current, span) => {
        setRange(label)
        setView(span)
        setPreset(current)
      },
      older: () => setExtra((n) => n + 2000),
    })
    plotRef.current = plot
    return () => plot.dispose()
  }, [charts])
  useEffect(() => {
    charts.plots.set(index, plotRef.current!)
    return () => {
      charts.plots.delete(index)
    }
  }, [charts, index])
  useEffect(() => {
    const plot = charts.plots.get(index)
    if (!plot || !hasData) return
    const r = p.range,
      from = r > 0 ? fromDay(bars.at(-1)!.date, r) : ''
    const start = !daily
      ? 0
      : r < 0
        ? Math.max(0, bars.length - plot.defaultBarCount())
        : p.period === 'month' && r > 0
          ? Math.max(0, bars.length - r)
          : Math.max(
              0,
              bars.findIndex((b) => b.date >= from),
            )
    plot.paint(bars, prefs, p, lang, bounds?.from ?? start, older, bounds ?? undefined)
  }, [bars, charts, daily, index, lang, older, p, prefs, bounds, hasData])
  const name = (n: Period) => periodName(n, t('line'))
  const span = view && hasData ? view : p.view
  const timeLabel = span ? windowLabel(span) : t('pickRange')
  const [firstTime, lastTime] = timeLabel.split(' — ')
  const invalidFormula = !pending && !failed && p.metric === 'formula' && !bars.length
  const empty = invalidFormula
    ? t(error || 'formulaEmpty', { code: missing })
    : bounds === null && !pending
      ? t('noWindow')
      : pending
        ? t(daily ? 'loadingDaily' : 'loadingMin')
        : failed
          ? t('loadErr')
          : daily
            ? p.metric === 'peerGap' || p.metric === 'percentile'
              ? t('noStudy')
              : t(
                  ['price', 'open', 'high', 'low', 'midpoint', 'volume'].includes(p.metric)
                    ? 'noPriceBefore'
                    : p.metric === 'nav' || p.metric === 'unitNav'
                      ? 'noNavBefore'
                      : 'noIopvBefore',
                )
            : p.period === 0
              ? t('noIntraday')
              : t('noMinBars', { date: p.cutoff })
  const focus = () => {
    if (!active) setDesk({ active: index })
  }
  return (
    <>
      <div
        className={'chart-pane' + (active ? ' is-active' : '')}
        data-pane={index}
        ref={root}
        onPointerDown={focus}
        onFocus={focus}
      >
        <div className="pane-bar">
          <div className="pane-bar-left">
            <Grip index={index} enabled={multi} />
            {p.metric === 'formula' ? (
              <button
                type="button"
                className="pane-formula formula-heading"
                title={formula.expression}
                aria-label={t('editFormula') + ' ' + formula.expression}
                aria-haspopup="dialog"
                onClick={() => setDesk({ active: index, dialog: 'formula' })}
              >
                <b>ƒx</b>
                <span>{title}</span>
                {(formula.name || nameKey || inputs.length > 1) && (
                  <small>{inputs.map((f) => f.code).join(' / ')}</small>
                )}
              </button>
            ) : (
              <>
                <select
                  className="pane-fund-sel"
                  title={f.code + ' ' + fundShort(f)}
                  aria-label={'Pane ' + (index + 1) + ' ETF'}
                  value={f.code}
                  onChange={(e) => {
                    focus()
                    selectFund(e.target.value, true)
                  }}
                >
                  {funds.map((x) => (
                    <option key={x.code} value={x.code}>
                      {x.code} {fundShort(x)}
                    </option>
                  ))}
                </select>
                <select
                  className="pane-metric-sel"
                  title={t(presets[p.metric].nameKey)}
                  aria-label={'Pane ' + (index + 1) + ' Metric'}
                  value={p.metric}
                  onChange={(e) => updatePane({ metric: e.target.value as Metric }, index)}
                >
                  {[derivedMetrics, basicMetrics].map((group, i) => (
                    <optgroup key={i} label={t(i ? 'basicMetrics' : 'derivedMetrics')}>
                      {group.map(
                        (metric) =>
                          (daily || !dailyOnly(metric)) &&
                          (metric !== 'peerGap' || comparable) && (
                            <option key={metric} value={metric}>
                              {t(presets[metric].nameKey)}
                            </option>
                          ),
                      )}
                    </optgroup>
                  ))}
                </select>
              </>
            )}
            <select
              className="pane-period-sel"
              title={name(p.period)}
              aria-label={'Pane ' + (index + 1) + ' Period'}
              value={p.period}
              onChange={(e) => {
                focus()
                period(parsePeriod(e.target.value), f.minuteHistory.dates[0])
              }}
            >
              {[...new Set<Period>([0, 1, 5, 15, 30, 60, 'day', 'month', p.period])].map((n) => (
                <option key={n} value={n}>
                  {name(n)}
                </option>
              ))}
            </select>
          </div>
          <div className="pane-bar-right">
            <span className="pane-live-val" hidden={!hasData} />
            <span className="pane-live-delta" hidden={!hasData} />
            <button
              hidden={custom && inputs.length !== 1}
              className={'pane-icon-btn pane-fav-btn' + (star ? ' active' : '')}
              aria-label={t(star ? 'removeWatch' : 'addWatch')}
              onClick={() => favorite(f.code)}
            >
              <Icon name="star" />
            </button>
            <button
              className="pane-icon-btn pane-max-btn hide-sm"
              aria-label={t(prefs.layout === '1x1' ? 'restoreCharts' : 'maximizeChart')}
              onClick={() =>
                layout(prefs.layout === '1x1' ? useDesk.getState().previous : '1x1', true)
              }
            >
              <Icon name={prefs.layout === '1x1' ? 'collapse' : 'expand'} />
            </button>
          </div>
        </div>
        <div className="pane-window">
          {custom ? (
            <button
              className="restore-preset"
              type="button"
              onClick={() => returnToPreset(index)}
              title={t('returnPreset')}
              aria-label={t('returnPreset')}
            >
              ↩ <span>{t('presets')}</span>
            </button>
          ) : (
            <button
              className="pane-formula"
              title={formula.expression}
              aria-label={t('formulaTitle')}
              aria-haspopup="dialog"
              onClick={() => setDesk({ active: index, dialog: 'formula' })}
            >
              ƒx
            </button>
          )}
          {p.metric === 'price' && daily && (
            <select
              aria-label={t('priceActivity')}
              className="activity-select"
              title={t('priceActivity')}
              value={prefs.volume ? (prefs.activity ?? 'amount') : 'off'}
              onChange={(e) =>
                preferences(
                  e.target.value === 'off'
                    ? { volume: false }
                    : { volume: true, activity: e.target.value as 'amount' | 'volume' },
                )
              }
            >
              <option value="amount">AMT</option>
              <option value="volume">VOL</option>
              <option value="off">{t('activityOff')}</option>
            </select>
          )}
          <button
            className="pane-window-btn"
            title={timeLabel + ' · UTC+8'}
            aria-label={t('pickRange')}
            aria-haspopup="dialog"
            onClick={() => setDesk({ active: index, dialog: 'window' })}
          >
            <Icon name="calendar" />
            <span>
              <time>{firstTime}</time>
              {lastTime && (
                <>
                  {' '}
                  — <time>{lastTime}</time>
                </>
              )}
            </span>
          </button>
          {multi && (
            <button
              className="sync-range"
              title={t('syncRange')}
              aria-label={t('syncShort')}
              disabled={!view || !hasData}
              onClick={() => view && syncWindow(index, view)}
            >
              <Icon name="sync" />
              {t('syncShort')}
            </button>
          )}
          {multi && (
            <button
              className="pane-icon-btn pane-close"
              title={t('removePane')}
              aria-label={t('removePane')}
              onClick={() => changeCount(index)}
            >
              <Icon name="x" />
            </button>
          )}
        </div>
        <div className="pane-stage">
          <div className="pane-hud" hidden={!hasData}>
            <div className="pane-hud-row1">
              <span className="hud-stamp" />
              {fallback && (
                <span className="hud-fallback" role="status">
                  {t(fallback)}
                </span>
              )}
              <span className="hud-ohlc" />
              <span className="hud-ref" />
            </div>
            <div className="pane-hud-studies" />
          </div>
          <div className="pane-plot" style={{ visibility: hasData ? 'visible' : 'hidden' }} />
          <div hidden={!hasData}>
            <span className="swing swing-hi" hidden />
            <span className="swing swing-lo" hidden />
            <div className="pane-vol-legend" hidden />
            <button
              className="pane-go-latest"
              hidden
              onClick={() => charts.plots.get(index)?.returnToEnd()}
            >
              {t('latestBtn')}
            </button>
          </div>
          {!hasData && (
            <div className="pane-status">
              {empty}{' '}
              {invalidFormula ? (
                <button onClick={() => setDesk({ active: index, dialog: 'formula' })}>
                  {t('editFormula')}
                </button>
              ) : (
                !pending && (
                  <button
                    onClick={() =>
                      p.cutoff || p.view ? updatePane({ cutoff: '', range: -1 }, index) : retry()
                    }
                  >
                    {t(p.cutoff || p.view ? 'latest' : 'retry')}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      </div>
      {active && (
        <Footer
          label={hasData ? range : ''}
          sources={sources}
          inputs={inputs}
          period={name(p.period)}
        />
      )}
    </>
  )
})
function Footer({
  label,
  sources,
  inputs,
  period,
}: {
  label: string
  sources: string[]
  inputs: Fund[]
  period: string
}) {
  const { t } = useText(),
    el = document.getElementById('stageFooter')
  if (!el) return null
  return createPortal(
    <>
      <span id="activeRangeInfo" className="stage-range">
        {label}
      </span>
      <div className="stage-links">
        {inputs.map((f, i) => (
          <a
            key={f.code}
            id={i ? undefined : 'minuteSource'}
            href={sources[i] || undefined}
            target="_blank"
            rel="noopener"
          >
            {f.code} {period} {t('sourceFeed')}
          </a>
        ))}
        <button className="link-quiet" onClick={() => setDesk({ dialog: 'sources' })}>
          {t('methodology')}
        </button>
        <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noopener">
          Lightweight Charts™
        </a>
      </div>
    </>,
    el,
  )
}
export default function Grid({ funds, charts, retry }: Omit<Props, 'index'>) {
  return (
    <ChartGrid>
      {(index, id) => <ChartPane key={id} {...{ charts, index, funds, retry }} />}
    </ChartGrid>
  )
}
export function ChartGrid({
  children,
  footer,
}: {
  children: (index: number, id: number) => React.ReactNode
  footer?: React.ReactNode
}) {
  const { t } = useText()
  const mode = useDesk((s) => (s.compact ? '1x1' : s.prefs.layout)),
    expanded = useDesk((s) => s.expanded),
    panes = useDesk((s) => s.prefs.panes),
    { splitX, splitY, splitA, splitB } = useDesk((s) => s.workspace)
  const viewport = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = viewport.current!
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const count = paneCount(mode)
  const stacked = count > 4 && size.width > 0 && size.width < 600
  const columns = count === 1 ? 1 : count > 4 && !stacked ? 3 : 2
  const rows = count < 3 ? 1 : stacked ? 3 : 2
  const height = Math.max(164 * rows, size.height)
  const minX = Math.min(
    100 / columns,
    Math.max(columns === 3 ? 18 : 28, 21200 / (size.width || 1000)),
  )
  const minY = Math.min(100 / rows, Math.max(rows === 3 ? 18 : 28, 16400 / height))
  const minThird = stacked ? minY : minX
  // Clamp the displayed ratios to the current space without destroying saved desktop sizes.
  const a = Math.min(100 - 2 * minThird, Math.max(minThird, splitA))
  const b = Math.max(a + minThird, Math.min(100 - minThird, splitB))
  const x = Math.min(100 - minX, Math.max(minX, splitX))
  const y = Math.min(100 - minY, Math.max(minY, splitY))
  const thirds = 'var(--splitA) calc(var(--splitB) - var(--splitA)) 1fr'
  return (
    <section
      id="chartStage"
      className={'chart-stage' + (expanded ? ' enlarged' : '')}
      aria-label="Charts"
    >
      <div className="chart-viewport" ref={viewport}>
        <div
          id="chartGrid"
          className="chart-grid"
          data-layout={mode}
          data-stacked={stacked}
          style={
            {
              '--splitX': x + '%',
              '--splitY': y + '%',
              '--splitA': a + '%',
              '--splitB': b + '%',
              gridTemplateColumns:
                columns === 3 ? thirds : columns === 2 ? 'var(--splitX) 1fr' : '1fr',
              gridTemplateRows: rows === 3 ? thirds : rows === 2 ? 'var(--splitY) 1fr' : '1fr',
              minHeight: 164 * rows,
            } as React.CSSProperties
          }
        >
          {Array.from({ length: count }, (_, index) => children(index, panes[index].id))}
          {columns === 2 && (
            <Divider vertical field="splitX" min={minX} max={100 - minX} value={x} />
          )}
          {rows === 2 && (
            <Divider vertical={false} field="splitY" min={minY} max={100 - minY} value={y} />
          )}
          {count > 4 && (
            <>
              <Divider
                vertical={!stacked}
                field="splitA"
                min={minThird}
                max={b - minThird}
                value={a}
              />
              <Divider
                vertical={!stacked}
                field="splitB"
                min={a + minThird}
                max={100 - minThird}
                value={b}
              />
            </>
          )}
        </div>
      </div>
      <div id="stageFooter" className="stage-strip">
        {footer}
        {expanded && (
          <button className="link-quiet exit-expanded" onClick={() => setDesk({ expanded: false })}>
            {t('tipCollapse')} · Esc · UTC+8
          </button>
        )}
      </div>
    </section>
  )
}
