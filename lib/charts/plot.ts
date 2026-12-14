import { premiumValue, presets } from '../market/formula'
import { priceUnitStart } from '../market/metrics'
import { barWindow, windowLabel, type TimeWindow } from './window'
import * as L from 'lightweight-charts'
import type { Bar } from '../market/types'
import { asClock, computeStudies } from '../market/study'
import { num, signed, signedNum, signDir } from '../format'
import { locale, type Lang } from '../locale'
import type { Preferences, Pane } from '../store'

type Bounds = { from: number; to: number }
export interface PlotEvents {
  crosshair: (time: number | null) => void
  range: (label: string, preset: number | null, view: TimeWindow) => void
  older: () => void
}
function volumeText(n: number, lang: Lang) {
  if (!Number.isFinite(n)) return '—'
  if (lang === 'zh') {
    return n >= 1e8
      ? num(n / 1e8, 2) + '亿'
      : n >= 1e4
        ? num(n / 1e4, n >= 1e7 ? 0 : 2) + '万'
        : num(n, 0)
  }
  return n >= 1e9
    ? num(n / 1e9, 2) + 'B'
    : n >= 1e6
      ? num(n / 1e6, 2) + 'M'
      : n >= 1e3
        ? num(n / 1e3, 1) + 'K'
        : num(n, 0)
}

function formatMetricVal(v: number, { metric, formula }: Pane, lang: Lang) {
  if (metric === 'amount') return '¥' + volumeText(v, lang)
  if (metric === 'peerGap') return signed(v) + 'pp'
  if (metric === 'volume') return volumeText(v, lang) + (lang === 'zh' ? '份' : '')
  if (['iopv', 'unitNav', 'priceGap', 'midpoint'].includes(metric)) return '¥' + num(v, 4)
  if (metric === 'formula')
    return (
      (formula?.unit === 'yuan' ? '¥' : '') +
      num(v, 4) +
      (formula?.unit === 'percent' ? '%' : formula?.unit === 'pp' ? 'pp' : '')
    )
  return presets[metric].unit === 'yuan' ? '¥' + num(v, 3) : num(v, 2) + '%'
}
export class Plot {
  private chart!: L.IChartApi
  private mainSeries!: L.ISeriesApi<'Candlestick' | 'Area' | 'Histogram'>
  private averageLine: L.IPriceLine | null = null
  private zeroLine: L.IPriceLine | null = null
  private volumeSeries: L.ISeriesApi<'Histogram'> | null = null
  private volumeLines: L.ISeriesApi<'Line'>[] = []
  private overlays: L.ISeriesApi<'Line'>[] = []
  private resizeObserver!: ResizeObserver
  private plotType = ''
  private graphKey = ''
  private barsOnScreen: Bar[] = []
  private barLookup = new Map<number, number>()
  private sums: number[] = []
  private presetStart = 0
  private viewStart = -1
  private viewEnd = -1
  private cursorTime: number | null = null
  private requested?: Bounds
  private viewRequest: Bounds | null = null
  private lastQuote: Bar | null = null
  private swingFrame = 0
  private syncing = false
  private closed = false
  private canExtend = false
  private prefs!: Preferences
  private lang!: Lang
  private cfg!: Pane
  private get isDaily() {
    return this.cfg.period === 'day' || this.cfg.period === 'month'
  }
  private get measure() {
    return this.isDaily && this.prefs.activity !== 'volume' ? 'amount' : 'volume'
  }
  private get study() {
    const { metric } = this.cfg
    if (!this.prefs.study) return ''
    if (metric === 'peerGap') return 'MA'
    if ((metric === 'price' || metric === 'percentile') && this.prefs.study === 'MA') return ''
    return this.prefs.study
  }
  private get periods() {
    return this.cfg.metric === 'peerGap' ? [20] : this.prefs.periods
  }
  private refs: L.ISeriesApi<'Line'>[] = []
  private get colors() {
    return this.prefs.theme === 'light'
      ? ['#d97706', '#2563eb', '#9333ea']
      : ['#f59e0b', '#38bdf8', '#c084fc']
  }
  private get up() {
    return this.prefs.palette === 'cn' ? '#f6465d' : '#0ecb81'
  }
  private get down() {
    return this.prefs.palette === 'cn' ? '#0ecb81' : '#f6465d'
  }
  private elVal: HTMLElement
  private elDelta: HTMLElement
  private elStamp: HTMLElement
  private elOhlc: HTMLElement
  private elRef: HTMLElement
  private elStudies: HTMLElement
  private elPlot: HTMLElement
  private elSwingHi: HTMLElement
  private elSwingLo: HTMLElement
  private elVolLegend: HTMLElement
  private elGoLatest: HTMLElement
  constructor(
    root: HTMLElement,
    private events: PlotEvents,
  ) {
    this.elVal = root.querySelector<HTMLElement>('.pane-live-val')!
    this.elDelta = root.querySelector<HTMLElement>('.pane-live-delta')!
    this.elStamp = root.querySelector<HTMLElement>('.hud-stamp')!
    this.elOhlc = root.querySelector<HTMLElement>('.hud-ohlc')!
    this.elRef = root.querySelector<HTMLElement>('.hud-ref')!
    this.elStudies = root.querySelector<HTMLElement>('.pane-hud-studies')!
    this.elPlot = root.querySelector<HTMLElement>('.pane-plot')!
    this.elSwingHi = root.querySelector<HTMLElement>('.swing-hi')!
    this.elSwingLo = root.querySelector<HTMLElement>('.swing-lo')!
    this.elVolLegend = root.querySelector<HTMLElement>('.pane-vol-legend')!
    this.elGoLatest = root.querySelector<HTMLElement>('.pane-go-latest')!
  }

  dispose() {
    this.closed = true
    this.viewRequest = null
    this.resizeObserver?.disconnect()
    this.chart?.remove()
    cancelAnimationFrame(this.swingFrame)
  }
  paint(
    bars: Bar[],
    prefs: Preferences,
    cfg: Pane,
    lang: Lang,
    start: number,
    older: boolean,
    requested?: Bounds,
  ) {
    // A sibling changing symbol does not invalidate this pane's calculated bars.
    const previous = this.prefs
    if (
      previous &&
      this.barsOnScreen === bars &&
      this.lang === lang &&
      previous.theme === prefs.theme &&
      previous.palette === prefs.palette &&
      previous.volume === prefs.volume &&
      previous.activity === prefs.activity &&
      previous.study === prefs.study &&
      previous.periods === prefs.periods &&
      previous.chartFields === prefs.chartFields
    ) {
      this.prefs = prefs
      return
    }
    if (
      cfg.view !== this.cfg?.view ||
      (cfg !== this.cfg && cfg.range === this.cfg?.range && cfg.range >= 0)
    )
      this.graphKey = ''
    this.prefs = prefs
    this.cfg = cfg
    this.lang = lang
    this.canExtend = older
    this.drawGraph(
      bars,
      cfg.period !== 0 && ['premium', 'nav', 'price'].includes(cfg.metric),
      [cfg.code, cfg.period, cfg.metric, cfg.formula?.expression, cfg.cutoff, cfg.range].join(':'),
      start,
      requested,
    )
  }
  defaultBarCount() {
    const w = this.elPlot.clientWidth || 500
    return Math.max(24, Math.floor((w - 56) / (w < 460 ? 6.5 : 8.5)))
  }

  ensureChart(candles: boolean, volume: boolean) {
    const volText = (v: number) => volumeText(v, this.lang)
    const shape = [
      candles,
      volume,
      this.cfg.metric,
      this.cfg.formula?.unit,
      this.measure,
      this.isDaily,
      this.cfg.period,
      this.prefs.palette,
      this.prefs.theme,
      this.lang,
    ].join(':')
    if (this.chart && this.plotType === shape) return true
    if (this.chart) {
      this.resizeObserver.disconnect()
      this.chart.remove()
    }
    this.averageLine = null
    this.zeroLine = null
    this.volumeSeries = null
    this.volumeLines = []
    this.overlays = []

    const dark = this.prefs.theme !== 'light'
    const timeVisible = !this.isDaily && this.cfg.period !== 240
    const metric = this.cfg.metric
    const priceFormat = {
      type: 'custom' as const,
      minMove:
        metric === 'volume' || metric === 'amount'
          ? 1
          : ['formula', 'iopv', 'unitNav', 'priceGap', 'midpoint'].includes(metric)
            ? 0.0001
            : ['price', 'open', 'high', 'low'].includes(metric)
              ? 0.001
              : 0.01,
      formatter: (v: number) => formatMetricVal(v, this.cfg, this.lang),
    }
    const volFormat = { type: 'custom' as const, minMove: 1, formatter: volText }
    const axis = {
      color: dark ? '#475569' : '#94a3b8',
      labelBackgroundColor: dark ? '#2563eb' : '#0f172a',
      style: L.LineStyle.Dashed,
    }

    this.chart = L.createChart(this.elPlot, {
      width: Math.max(100, this.elPlot.clientWidth),
      height: Math.max(100, this.elPlot.clientHeight),
      layout: {
        background: { type: L.ColorType.Solid, color: dark ? '#10141b' : '#ffffff' },
        textColor: dark ? '#7c8799' : '#64748b',
        fontFamily: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
        fontSize: 11,
        attributionLogo: false,
        panes: { enableResize: false, separatorColor: dark ? '#232a37' : '#e2e8f0' },
      },
      grid: {
        vertLines: { color: dark ? '#181e29' : '#f1f5f9' },
        horzLines: { color: dark ? '#181e29' : '#f1f5f9' },
      },
      rightPriceScale: {
        borderVisible: true,
        borderColor: dark ? '#232a37' : '#e2e8f0',
        scaleMargins: { top: 0.22, bottom: 0.12 },
        minimumWidth: 56,
      },
      timeScale: {
        borderColor: dark ? '#232a37' : '#e2e8f0',
        rightOffset: timeVisible && candles ? 3 : 0,
        minBarSpacing: 0.001,
        // Allow an exact single-bar interval without discarding MA history or panning.
        maxBarSpacing: 8192,
        lockVisibleTimeRangeOnResize: true,
        fixLeftEdge: true,
        fixRightEdge: true,
        timeVisible,
        secondsVisible: false,
        tickMarkFormatter: (t: L.Time, kind: number) => this.tickLabel(t, kind),
      },
      localization: {
        locale: this.lang === 'zh' ? 'zh-CN' : 'en-US',
        timeFormatter: (tm: L.Time) => this.dateLabel(tm),
      },
      crosshair: { mode: L.CrosshairMode.Normal, vertLine: axis, horzLine: axis },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: false },
      },
    })
    this.plotType = shape

    const common = {
      priceFormat,
      priceLineSource: L.PriceLineSource.LastVisible,
      priceLineStyle: L.LineStyle.Dashed,
      priceLineWidth: 1 as const,
      lastValueVisible: true,
    }
    this.mainSeries =
      metric === 'volume' || metric === 'amount'
        ? this.chart.addSeries(L.HistogramSeries, common)
        : candles
          ? this.chart.addSeries(L.CandlestickSeries, {
              ...common,
              upColor: this.up,
              downColor: this.down,
              wickUpColor: this.up,
              wickDownColor: this.down,
              borderVisible: false,
            })
          : this.chart.addSeries(L.AreaSeries, {
              ...common,
              lineColor: '#3b82f6',
              lineWidth: 2,
              topColor: 'rgba(59,130,246,0.22)',
              bottomColor: 'rgba(59,130,246,0.01)',
              crosshairMarkerRadius: 3.5,
            })

    const lineOpts = {
      lineWidth: 1 as const,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    }
    this.refs =
      metric === 'price'
        ? [this.colors[0], this.colors[2]].map((color) =>
            this.chart.addSeries(L.LineSeries, { ...lineOpts, color, priceFormat }),
          )
        : []
    this.overlays = this.colors.map((color) =>
      this.chart.addSeries(L.LineSeries, { ...lineOpts, color, priceFormat }),
    )

    if (volume) {
      this.volumeSeries = this.chart.addSeries(
        L.HistogramSeries,
        { priceFormat: volFormat, lastValueVisible: false, priceLineVisible: false },
        1,
      )
      this.volumeLines = this.colors
        .slice(0, 2)
        .map((color) =>
          this.chart.addSeries(L.LineSeries, { ...lineOpts, color, priceFormat: volFormat }, 1),
        )
      this.chart.panes()[0].setStretchFactor(3.8)
      this.chart.panes()[1].setStretchFactor(1.0)
      this.volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.3, bottom: 0.08 } })
    }

    this.chart.subscribeCrosshairMove((p) => {
      if (this.syncing || this.closed) return
      const t = p.point && typeof p.time === 'number' && this.barLookup.has(p.time) ? p.time : null
      this.cursorTime = t
      this.displayedQuote()
      this.events.crosshair(t)
    })
    this.chart.timeScale().subscribeVisibleLogicalRangeChange(() => this.scheduleSwings())
    this.chart.timeScale().subscribeVisibleTimeRangeChange(() => this.scheduleSwings())

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const {
        contentRect: { width, height },
      } of entries) {
        if (width > 10 && height > 10 && this.chart) {
          this.chart.resize(Math.floor(width), Math.floor(height))
          this.scheduleSwings()
        }
      }
    })
    this.resizeObserver.observe(this.elPlot)
    return true
  }

  dateLabel(t: L.Time) {
    const iso = new Date((Number(t) + 28800) * 1000).toISOString()
    return this.isDaily ? iso.slice(0, 10) : iso.slice(5, 10) + ' ' + iso.slice(11, 16)
  }

  tickLabel(t: L.Time, kind: number) {
    const d = new Date((Number(t) + 28800) * 1000).toISOString()
    if (this.cfg.period === 0 && !this.cfg.view) return d.slice(11, 16)
    if (kind === 0) return d.slice(0, 4)
    if (this.cfg.period === 'month') return d.slice(0, 7).replace('-', '/')
    if (kind === 1 && this.isDaily && !this.cfg.range) return d.slice(0, 7).replace('-', '/')
    return kind <= 2 || this.isDaily || this.cfg.period === 240
      ? d.slice(5, 10).replace('-', '/')
      : d.slice(11, 16)
  }

  drawGraph(bars: Bar[], candles: boolean, key: string, start = 0, requested?: Bounds) {
    const vol = this.cfg.metric === 'price' && this.prefs.volume && bars.some((b) => b.volume > 0)
    const prev =
      this.graphKey === key && this.chart
        ? this.viewRequest || this.chart.timeScale().getVisibleLogicalRange()
        : null
    // A persisted interval may initially match only the local archive. Expand it
    // when the live tail arrives, unless the user already panned or zoomed away.
    const oldWindow = this.requested
    this.requested = requested
    const lastLen = this.barsOnScreen.length,
      oldFirst = this.barsOnScreen[0]?.time
    computeStudies(bars, this.study, this.periods, vol, this.measure)
    if (!this.ensureChart(candles, vol)) return

    this.presetStart = start
    this.viewStart = this.viewEnd = -1
    this.cursorTime = this.viewRequest = this.lastQuote = null
    this.sums = [0]
    if (this.isDaily) for (const b of bars) this.sums.push(this.sums.at(-1)! + b.close)
    this.barsOnScreen = bars
    this.barLookup = new Map(bars.map((b, i) => [b.time, i]))
    this.graphKey = key

    this.elVolLegend.hidden = !vol

    if (this.averageLine) {
      this.mainSeries.removePriceLine(this.averageLine)
      this.averageLine = null
    }
    if (this.zeroLine) {
      this.mainSeries.removePriceLine(this.zeroLine)
      this.zeroLine = null
    }

    this.mainSeries.setData(
      bars.map(({ time, open, high, low, close }, i) =>
        this.cfg.metric === 'volume' || this.cfg.metric === 'amount'
          ? {
              time: time as L.UTCTimestamp,
              value: close,
              color: (close >= (bars[i - 1]?.close ?? close) ? this.up : this.down) + 'ab',
            }
          : candles
            ? { time: time as L.UTCTimestamp, open, high, low, close }
            : { time: time as L.UTCTimestamp, value: close },
      ),
    )

    this.refs.forEach((series, i) =>
      series.setData(
        bars.map((b) => {
          const value = i === 0 ? b.iopv : b.nav,
            time = b.time as L.UTCTimestamp
          return value != null && value > 0 ? { time, value } : { time }
        }),
      ),
    )
    const cf = this.prefs.chartFields
    if (cf.zeroLine && this.cfg.metric !== 'price') {
      const hasNeg = bars.some((b) => (candles ? b.low : b.close) < 0)
      const hasPos = bars.some((b) => (candles ? b.high : b.close) > 0)
      if ((hasNeg && hasPos) || this.cfg.metric === 'peerGap') {
        this.zeroLine = this.mainSeries.createPriceLine({
          price: 0,
          color: '#64748b',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: ['premium', 'nav'].includes(this.cfg.metric) ? '0%' : '0',
        })
      }
    }
    if (cf.meanLine && this.isDaily) {
      this.averageLine = this.mainSeries.createPriceLine({
        price: (this.sums.at(-1)! - this.sums[start]) / (bars.length - start),
        color: '#3b82f6',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: false,
      })
    }

    const pts = (name: 'overlays' | 'vma', i: number) =>
      bars
        .filter((b) => Number.isFinite(b[name][i]))
        .map((b) => ({ time: b.time as L.UTCTimestamp, value: b[name][i]! }))
    this.overlays.forEach((s, i) => s.setData(pts('overlays', i)))
    if (vol) {
      const measure = this.measure
      this.volumeSeries!.setData(
        bars.map((b, i) => {
          const up = b.close >= (candles ? b.open : (bars[i - 1]?.close ?? b.close))
          return b[measure]
            ? {
                time: b.time as L.UTCTimestamp,
                value: b[measure]!,
                color: (up ? this.up : this.down) + '75',
              }
            : { time: b.time as L.UTCTimestamp }
        }),
      )
      this.volumeLines.forEach((s, i) => s.setData(pts('vma', i)))
    }

    const stillOnRequest =
      prev &&
      oldWindow &&
      Math.abs(prev.from - oldWindow.from) < 0.01 &&
      Math.abs(prev.to - oldWindow.to) < 0.01
    if (requested && (!prev || !this.barLookup.has(oldFirst) || stillOnRequest))
      this.moveWindow(requested)
    else if (prev && lastLen === bars.length) this.moveWindow(prev)
    else if (prev && lastLen && this.barLookup.has(oldFirst)) {
      const shift =
        !requested && prev.to >= lastLen - 1 ? bars.length - lastLen : this.barLookup.get(oldFirst)!
      this.moveWindow({ from: prev.from + shift, to: prev.to + shift })
    } else {
      this.resetView()
    }
    this.scheduleSwings()
  }

  displayedQuote() {
    const idx = this.barLookup.get(this.cursorTime ?? -1) ?? -1
    const b = this.barsOnScreen[idx >= this.viewStart && idx <= this.viewEnd ? idx : this.viewEnd]
    if (b && this.lastQuote !== b) {
      this.lastQuote = b
      this.showQuote(b)
    }
  }

  showQuote(b: Bar) {
    const { t } = locale(this.lang)
    const volText = (v: number) => volumeText(v, this.lang)
    if (!b || !this.barsOnScreen.length) return
    const metric = this.cfg.metric
    const formula = metric === 'formula' ? this.cfg.formula : undefined,
      isPrice = metric === 'price',
      gap = metric === 'priceGap',
      reference = metric === 'iopv' || metric === 'unitNav',
      relative = !formula && !gap && !['premium', 'nav', 'percentile', 'peerGap'].includes(metric),
      daily = this.isDaily,
      monthly = this.cfg.period === 'month'
    const isCandle = this.mainSeries?.seriesType() === 'Candlestick'
    const byNav =
      formula?.expression.toLowerCase().includes('.nav') ||
      metric === 'nav' ||
      metric === 'unitNav' ||
      (daily && isPrice && !b.iopv && b.nav)
    const ref = byNav ? b.nav : b.iopv
    const idx = this.barLookup.get(b.time)!
    const prevBar = idx > 0 ? this.barsOnScreen[idx - 1] : null
    const base = isCandle ? b.open : (prevBar?.close ?? b.close)
    const dir =
      formula || reference || gap
        ? signDir(b.close - base, 4)
        : isPrice
          ? signDir(b.close - base, 3)
          : signDir(b.close - base, 2)
    const color = dir > 0 ? this.up : dir < 0 ? this.down : 'var(--ink)'

    this.elVal.textContent =
      formula || relative || gap || metric === 'peerGap' || metric === 'percentile'
        ? formatMetricVal(b.close, this.cfg, this.lang)
        : signed(b.close) + '%'
    this.elVal.style.color = color

    if (prevBar && relative && prevBar.date < priceUnitStart(this.cfg.code, b.date)) {
      this.elDelta.textContent = t('splitDay')
      this.elDelta.style.color = 'var(--muted)'
    } else if (prevBar && (!relative || prevBar.close > 0)) {
      const pChg = relative ? (b.close / prevBar.close - 1) * 100 : b.close - prevBar.close
      const pDir = signDir(pChg, formula || gap ? 4 : 2)
      this.elDelta.textContent = formula
        ? signedNum(pChg, 4) +
          (formula.unit === 'percent' || formula.unit === 'pp'
            ? 'pp'
            : formula.unit === 'yuan'
              ? '¥'
              : '')
        : gap
          ? signedNum(pChg, 4) + '¥'
          : signed(pChg) + (relative ? '%' : 'pp')
      this.elDelta.style.color = pDir > 0 ? this.up : pDir < 0 ? this.down : 'var(--muted)'
    } else {
      this.elDelta.textContent = ''
    }

    this.elStamp.textContent =
      monthly && b.firstDate
        ? b.date.slice(0, 7) + ' (' + b.firstDate.slice(5) + '~' + b.date.slice(5) + ')'
        : b.date + (daily ? '' : ' ' + asClock(b.minute!))

    const fmt = (v: number) => formatMetricVal(v, this.cfg, this.lang)
    this.elOhlc.innerHTML = isCandle
      ? '<span>O <b>' +
        fmt(b.open) +
        '</b></span><span>H <b>' +
        fmt(b.high) +
        '</b></span><span>L <b>' +
        fmt(b.low) +
        '</b></span><span>C <b style="color:' +
        color +
        '">' +
        fmt(b.close) +
        '</b></span>'
      : '<span>' + t('curVal') + ' <b style="color:' + color + '">' + fmt(b.close) + '</b></span>'

    const peer = isPrice
      ? ref
        ? t(byNav ? 'metricNav' : 'metricPremium') +
          ' ' +
          signed(premiumValue({ close: b.price, ...(byNav ? { nav: ref } : { iopv: ref }) })!) +
          '%'
        : ''
      : t(daily ? 'price' : 'metricPrice') + ' ¥' + num(b.price, 3)
    const refTag =
      (monthly
        ? byNav
          ? t('monthNavTag') + ' '
          : t('monthIopvTag') + ' '
        : byNav
          ? t('navTag') + ' '
          : 'IOPV ') + (ref ? num(ref, 4) : '—')
    this.elRef.textContent = formula
      ? ''
      : [peer, reference ? '' : refTag].filter(Boolean).join(' · ')

    if (metric === 'premium' && daily)
      this.elRef.textContent +=
        ' · ' + t('metricPct') + ' ' + (b.pct250 != null ? num(b.pct250, 1) + '%' : '—')
    if (metric === 'nav')
      this.elRef.textContent +=
        ' · ' +
        t('refBias') +
        ' ' +
        (b.nav && b.iopv ? signed((b.iopv / b.nav - 1) * 100) + '%' : '—')
    if (metric === 'peerGap')
      this.elRef.textContent =
        t('peerMedian') +
        ' ' +
        num(b.peermedian!, 2) +
        '% · ' +
        t('peerRank') +
        ' ' +
        b.rank +
        '/' +
        b.peerCount +
        ' · ' +
        t('aboveMin') +
        ' ' +
        num(b.aboveMin!, 2) +
        'pp'
    if (metric === 'percentile')
      this.elRef.textContent =
        t('metricPremium') + ' ' + signed((b.price / b.iopv! - 1) * 100) + '%'
    if (isPrice)
      this.elRef.innerHTML =
        '<span style="color:' +
        this.colors[0] +
        '">━ IOPV ' +
        (b.iopv ? num(b.iopv, 4) : '—') +
        '</span>' +
        (daily
          ? ' · <span style="color:' +
            this.colors[2] +
            '">━ NAV ' +
            (b.nav ? num(b.nav, 4) : '—') +
            '</span>'
          : '')
    const study = this.study
    const labels = study === 'BOLL' ? ['BOLL', 'UP', 'DN'] : this.periods.map((n) => study + n)
    const cols = this.colors
    this.elStudies.innerHTML = study
      ? labels
          .map(
            (name, i) =>
              '<span style="color:' +
              cols[i] +
              '">' +
              name +
              ' <b>' +
              (Number.isFinite(b.overlays[i])
                ? formatMetricVal(b.overlays[i]!, this.cfg, this.lang)
                : '—') +
              '</b></span>',
          )
          .join('')
      : ''
    this.elStudies.hidden = !study

    if (this.volumeSeries) {
      const amount = this.measure === 'amount'
      const u = this.lang === 'zh' ? (amount ? '元' : b.volumeUnit || '份') : amount ? ' CNY' : ''
      this.elVolLegend.innerHTML =
        (amount ? '<span>AMT ' : '<span>VOL ') +
        (b[this.measure] != null ? volText(b[this.measure]!) : '—') +
        u +
        '</span>' +
        ['MA5', 'MA10']
          .map(
            (n, i) =>
              '<span style="color:' +
              cols[i] +
              '">' +
              n +
              ' ' +
              (Number.isFinite(b.vma[i]) ? volText(b.vma[i]!) : '—') +
              '</span>',
          )
          .join('')
    }
  }

  updateWindow(first: number, last: number) {
    const { t } = locale(this.lang)
    if (first < 0 || last < first || !this.barsOnScreen[last]) return
    if (first === this.viewStart && last === this.viewEnd) {
      this.displayedQuote()
      return
    }
    this.viewStart = first
    this.viewEnd = last
    const atEnd = last === this.barsOnScreen.length - 1
    const view = barWindow(this.barsOnScreen[first], this.barsOnScreen[last])
    this.elGoLatest.hidden = atEnd
    if (this.isDaily) {
      const count = last - first + 1
      const avg = (this.sums[last + 1] - this.sums[first]) / count
      if (this.averageLine) this.averageLine.applyOptions({ price: avg })
      {
        const unit = this.cfg.period === 'month' ? t('unitMonth') : t('unitDay')
        const label =
          this.barsOnScreen[first].firstDate +
          ' — ' +
          this.barsOnScreen[last].date +
          ' · ' +
          count +
          unit +
          ' · ' +
          t('mean') +
          ' ' +
          formatMetricVal(avg, this.cfg, this.lang)
        const cur =
          atEnd && first === 0
            ? 0
            : atEnd && first === this.presetStart && !this.cfg.view
              ? this.cfg.range
              : null
        this.events.range(label, cur, view)
      }
    } else this.events.range(windowLabel(view), null, view)
    this.displayedQuote()
  }

  linkVisibleWindow() {
    if (this.viewRequest || !this.chart || !this.barsOnScreen.length) return
    const w = this.chart.timeScale().getVisibleRange()
    if (!w) return
    const first = this.barLookup.get(Number(w.from)),
      last = this.barLookup.get(Number(w.to))
    if (first !== undefined && last !== undefined) this.updateWindow(first, last)
  }

  moveWindow(bounds: Bounds) {
    if (!this.chart || !this.barsOnScreen.length) return
    this.cursorTime = null
    this.chart.clearCrosshairPosition()
    const req = (this.viewRequest = { ...bounds })
    this.chart.timeScale().setVisibleLogicalRange(bounds)
    this.updateWindow(
      Math.max(0, Math.floor(bounds.from)),
      Math.min(this.barsOnScreen.length - 1, Math.ceil(bounds.to)),
    )
    requestAnimationFrame(() => {
      if (this.viewRequest !== req) return
      this.viewRequest = null
      this.linkVisibleWindow()
      this.scheduleSwings()
    })
  }

  resetView() {
    if (!this.chart || !this.barsOnScreen.length) return
    const n = this.barsOnScreen.length
    if (this.isDaily || this.cfg.period === 0) {
      this.moveWindow({ from: this.presetStart, to: n - 1 })
    } else if (n < 8) {
      this.moveWindow({ from: -1, to: 9 })
    } else {
      const count = Math.min(n, this.defaultBarCount())
      this.moveWindow({ from: n - count - 0.5, to: n + Math.min(3, count / 10) })
    }
  }

  returnToEnd() {
    if (!this.chart || !this.barsOnScreen.length) return
    const vis = this.chart.timeScale().getVisibleLogicalRange()
    if (!vis) return
    const end = this.barsOnScreen.length - 1
    const w = Math.min(end, Math.max(1, Math.round(vis.to - vis.from)))
    this.moveWindow({ from: end - w, to: end })
  }

  zoom(amount: number) {
    if (!this.chart || this.barsOnScreen.length < 2) return
    const vis = this.viewRequest || this.chart.timeScale().getVisibleLogicalRange()
    if (!vis) return
    const end = this.barsOnScreen.length - 1
    const size = Math.min(end, Math.max(7, Math.round((vis.to - vis.from) * amount)))
    const to = Math.max(size, Math.min(end, Math.ceil(vis.to)))
    this.moveWindow({ from: to - size, to })
  }

  measureSwings() {
    this.swingFrame = 0
    if (!this.chart || !this.barsOnScreen.length) return
    this.linkVisibleWindow()
    const pane = this.chart.paneSize(0),
      scale = this.chart.timeScale(),
      vis = scale.getVisibleLogicalRange()
    if (this.volumeSeries) this.elVolLegend.style.top = pane.height + 3 + 'px'
    this.elSwingHi.hidden = this.elSwingLo.hidden = true
    const cf = this.prefs.chartFields

    if (this.canExtend && vis && vis.from < 40) {
      this.canExtend = false
      this.events.older()
      return
    }
    if (!cf.swings || !vis || this.mainSeries.seriesType() !== 'Candlestick' || pane.width < 120)
      return
    let high = -Infinity,
      low = Infinity,
      ih,
      il
    for (
      let i = Math.max(0, Math.ceil(vis.from));
      i <= Math.min(this.barsOnScreen.length - 1, Math.floor(vis.to));
      i++
    ) {
      const b = this.barsOnScreen[i]
      if (b.high > high) {
        high = b.high
        ih = i
      }
      if (b.low < low) {
        low = b.low
        il = i
      }
    }
    if (ih === undefined || il === undefined || high === low) return
    const hudHeight = this.elStamp.closest<HTMLElement>('.pane-hud')?.offsetHeight ?? 0
    const place = (el: HTMLElement, i: number, p: number, up: boolean) => {
      const x = scale.logicalToCoordinate(i as L.Logical),
        y = this.mainSeries.priceToCoordinate(p)
      if (x === null || y === null || y < 0 || y > pane.height) return
      el.textContent = formatMetricVal(p, this.cfg, this.lang)
      el.classList.toggle('flip', x > pane.width / 2)
      el.style.left = x + 'px'
      el.style.top = Math.max(hudHeight + 5, Math.min(pane.height - 18, y + (up ? -20 : 4))) + 'px'
      el.hidden = false
    }
    place(this.elSwingHi, ih, high, true)
    place(this.elSwingLo, il, low, false)
  }

  scheduleSwings() {
    if (!this.closed && !this.swingFrame)
      this.swingFrame = requestAnimationFrame(() => this.measureSwings())
  }

  setExternalCrosshair(time: number | null) {
    if (!this.chart || !this.mainSeries || this.closed) return
    if (time !== null && this.barLookup.has(time)) {
      const idx = this.barLookup.get(time)!
      const b = this.barsOnScreen[idx]
      this.cursorTime = time
      this.displayedQuote()
      this.syncing = true
      try {
        this.chart.setCrosshairPosition(b.close, time as L.UTCTimestamp, this.mainSeries)
      } finally {
        this.syncing = false
      }
    } else {
      this.cursorTime = null
      this.displayedQuote()
      this.syncing = true
      try {
        this.chart.clearCrosshairPosition()
      } finally {
        this.syncing = false
      }
    }
  }
}
