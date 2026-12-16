import { quoteColumns, type QuoteTable } from './market/columns'
import {
  presetMetrics,
  bindFormula,
  chartProgram,
  validFormula,
  type Formula,
  type Preset,
} from './market/formula'
import { adaptWindow, type TimeWindow } from './charts/window'
import type { Basis } from './market/metrics'
import { create } from 'zustand'
import { useMemo } from 'react'
import { locale, detectBrowserLang, LANG_KEY, type Lang, type MessageKey } from './locale'
import { read, write } from './storage'
import type { Period, Metric } from './market/types'

export interface Pane {
  id: number
  view?: TimeWindow
  code: string
  metric: Metric
  formula?: Formula
  preset?: Preset
  presetCode?: string
  period: Period
  cutoff: string
  range: number
}
export const layouts = ['1x1', '2x1', '3', '2x2', '5', '3x2'] as const
export type Layout = (typeof layouts)[number]
export type Study = 'MA' | 'EMA' | 'BOLL' | ''
export const fields = {
  swings: true,
  meanLine: true,
  zeroLine: true,
}
export interface Preferences {
  layout: Layout
  panes: Pane[]
  study: Study
  periods: number[]
  activity?: 'amount' | 'volume'
  volume: boolean
  theme: 'dark' | 'light'
  palette: 'cn' | 'global'
  chartFields: typeof fields
}
const overviewMetrics: Preset[] = ['premium', 'nav', 'price', 'peerGap', 'unitNav', 'volume']
export const dailyOnly = (metric: Metric) =>
  ['nav', 'unitNav', 'amount', 'peerGap', 'percentile'].includes(metric)
export function availablePreset(preset: Preset, period: Period): Preset {
  return !isDaily(period) && dailyOnly(preset) ? intradayMetric(preset) : preset
}
function intradayMetric(m: Metric): Preset {
  return m === 'unitNav' ? 'iopv' : m === 'amount' ? 'volume' : 'premium'
}
function overviewPanes(code: string): Pane[] {
  return overviewMetrics.map((metric, id) => ({
    id,
    code,
    metric,
    period: 'day',
    cutoff: '',
    range: -1,
  }))
}
export const defaults: Preferences = {
  layout: '2x2',
  panes: overviewPanes('513100'),
  study: 'MA',
  periods: [7, 25, 99],
  theme: 'dark',
  palette: 'cn',
  chartFields: fields,
  volume: true,
  activity: 'amount',
}
const defaultPanels = {
  showMarketWatch: true,
  showNavigator: true,
  showToolbox: true,
}
export const workspaceDefaults = {
  ...defaultPanels,
  startupPanels: defaultPanels,
  splitX: 50,
  splitY: 50,
  splitA: 100 / 3,
  splitB: 200 / 3,
  marketShare: 60,
  sidebarWidth: 286,
  toolboxHeight: 230,
  toolboxTab: 'table',
  mwPriceCols: [] as string[],
  tbPriceCols: ['fav', 'market', 'avg20', 'spark'],
  mwCols: [] as string[],
  tbCols: ['fav', 'market', 'avg20', 'pct1y', 'zscore', 'spread', 'spark'],
}
type Workspace = typeof workspaceDefaults
const keys = {
  prefs: 'navscope.terminal.v3',
  workspace: 'navscope.workspace.v1',
  favorites: 'navscope.favorites',
}
export type Dialog =
  | 'settings'
  | 'period'
  | 'customize'
  | 'sources'
  | 'valuation'
  | 'cutoff'
  | 'window'
  | 'formula'
  | null
type Log = { stamp: string; key: MessageKey; vars: Record<string, number | string>; level: string }
interface State {
  ready: boolean
  lang: Lang
  prefs: Preferences
  workspace: Workspace
  favorites: string[]
  active: number
  mobile: string
  compact: boolean
  expanded: boolean
  dialog: Dialog
  basis: Basis
  asOf: string
  venue: string
  benchmark: string
  watch: boolean
  tier: string
  search: string
  mwSearch: string
  logs: Log[]
  toast: Log | null
  previous: Layout
  restoredIndex: number
}
const initial: State = {
  ready: false,
  lang: 'en',
  prefs: defaults,
  workspace: workspaceDefaults,
  favorites: [],
  active: 0,
  mobile: 'chart',
  compact: false,
  expanded: false,
  dialog: null,
  basis: 'iopv',
  asOf: '',
  venue: 'all',
  benchmark: 'all',
  watch: false,
  tier: 'all',
  search: '',
  mwSearch: '',
  logs: [],
  toast: null,
  previous: '2x2',
  restoredIndex: 0,
}
export const useDesk = create<State>(() => initial)
// Visible range changes frequently during zoom. Subscribe only the range controls.
export const usePreset = create<{ values: Record<number, number | null> }>(() => ({ values: {} }))
export const setDesk = useDesk.setState
const get = useDesk.getState
export const useText = () => {
  const lang = useDesk((s) => s.lang)
  return useMemo(() => locale(lang), [lang])
}
export const isDaily = (n: Period) => n === 'day' || n === 'month'
export const paneCount = (layout: Layout) => layouts.indexOf(layout) + 1
export const periodName = (n: Period, line: string) =>
  n === 'day' ? 'D1' : n === 'month' ? 'MN' : n === 0 ? line : n % 60 === 0 ? 'H' + n / 60 : 'M' + n
function readPreferences(key: string) {
  const saved = read<Partial<Preferences> & { syncCrosshair?: boolean }>(key, {})
  // Older workspaces could disable crosshair linking.
  if (Object.hasOwn(saved, 'syncCrosshair')) {
    delete saved.syncCrosshair
    write(key, saved)
  }
  return saved
}
export function loadDesk() {
  if (get().ready) return
  const saved = readPreferences(keys.prefs),
    old = readPreferences('navscope.charts.v2')
  // Replace only the untouched legacy starter set. Keep manual layouts and formulas.
  const legacy =
    saved.layout === '2x2' &&
    saved.panes?.length === 4 &&
    saved.panes.every(
      (p, i) =>
        p.code === ['513100', '159941', '159509', '513300'][i] &&
        p.id === i &&
        p.metric === 'premium' &&
        p.period === 'day' &&
        !p.view &&
        !p.cutoff &&
        p.range === -1 &&
        !p.formula,
    )
  const oldOverview =
    saved.layout === '2x2' &&
    saved.panes?.length === 6 &&
    saved.panes.every(
      (p, i) =>
        p.code === saved.panes?.[0]?.code &&
        p.metric === ['premium', 'nav', 'price', 'iopv', 'unitNav', 'volume'][i] &&
        p.id === i &&
        p.period === 'day' &&
        !p.cutoff &&
        !p.view &&
        !p.formula &&
        p.range === -1,
    )
  const prefs = {
    ...defaults,
    ...old,
    ...saved,
    chartFields: {
      swings: saved.chartFields?.swings ?? fields.swings,
      meanLine: saved.chartFields?.meanLine ?? fields.meanLine,
      zeroLine: saved.chartFields?.zeroLine ?? fields.zeroLine,
    },
    panes: defaults.panes.map((base, i) => {
      const p = {
        ...base,
        code: saved.panes?.[0]?.code ?? base.code,
        ...(legacy || oldOverview ? {} : saved.panes?.[i]),
      }
      if (
        !isDaily(p.period) &&
        !(Number.isInteger(p.period) && Number(p.period) >= 0 && Number(p.period) <= 240)
      )
        p.period = 'day'
      if (p.formula && validFormula(p.formula)) {
        try {
          const migrated = bindFormula(p.formula, p.code)
          const program = chartProgram(migrated.expression)
          p.formula = migrated
          if (p.metric === 'formula') p.code = program.codes[0]
        } catch {
          delete p.formula
        }
      } else delete p.formula
      if (typeof p.presetCode !== 'string' || !/^\d{6}$/.test(p.presetCode)) delete p.presetCode
      if (p.preset && !presetMetrics.includes(p.preset)) delete p.preset
      if (p.metric === 'formula' ? !p.formula : !presetMetrics.includes(p.metric))
        p.metric = 'premium'
      if (!isDaily(p.period) && dailyOnly(p.metric)) p.metric = intradayMetric(p.metric)
      if (p.view) {
        const valid = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/
        if (!valid.test(p.view.from) || !valid.test(p.view.to) || p.view.from > p.view.to)
          delete p.view
        else p.view = adaptWindow(p.view, p.period)
      }
      return p
    }),
  }
  if (
    new Set(prefs.panes.map((p) => p.id)).size !== layouts.length ||
    prefs.panes.some((p) => !Number.isInteger(p.id))
  )
    prefs.panes.forEach((p, i) => (p.id = i))
  if (!layouts.includes(prefs.layout)) prefs.layout = '2x2'
  if (!['MA', 'EMA', 'BOLL', ''].includes(prefs.study)) prefs.study = 'MA'
  if (
    !Array.isArray(prefs.periods) ||
    prefs.periods.length !== 3 ||
    !prefs.periods.every((n) => Number.isInteger(n) && n >= 2 && n <= 250)
  )
    prefs.periods = defaults.periods
  if (
    saved.panes?.some(
      (pane, i) => pane?.formula?.expression !== prefs.panes[i]?.formula?.expression,
    )
  )
    write(keys.prefs, prefs)
  const stored = read<Partial<Workspace>>(keys.workspace, {})
  // Old toolbar toggles saved transient panel state as defaults. Only explicit startup settings persist now.
  const startupPanels = { ...defaultPanels, ...stored.startupPanels }
  const workspace = { ...workspaceDefaults, ...stored, startupPanels, ...startupPanels }
  for (const k of ['splitX', 'splitY'] as const)
    if (!Number.isFinite(workspace[k]) || workspace[k] < 28 || workspace[k] > 72) workspace[k] = 50
  if (!(
    Number.isFinite(workspace.splitA) &&
    Number.isFinite(workspace.splitB) &&
    workspace.splitA >= 18 &&
    workspace.splitB <= 82 &&
    workspace.splitB - workspace.splitA >= 18
  )) {
    workspace.splitA = 100 / 3
    workspace.splitB = 200 / 3
  }
  if (
    !Number.isFinite(workspace.marketShare) ||
    workspace.marketShare < 25 ||
    workspace.marketShare > 85
  )
    workspace.marketShare = workspaceDefaults.marketShare
  if (!Number.isFinite(workspace.sidebarWidth))
    workspace.sidebarWidth = workspaceDefaults.sidebarWidth
  if (!Number.isFinite(workspace.toolboxHeight))
    workspace.toolboxHeight = workspaceDefaults.toolboxHeight
  if (!['table', 'matrix', 'journal'].includes(workspace.toolboxTab)) workspace.toolboxTab = 'table'
  for (const k of Object.keys(quoteColumns) as QuoteTable[]) {
    const savedCols = workspace[k]
    workspace[k] = Array.isArray(savedCols)
      ? quoteColumns[k].extra.filter((id) => savedCols.includes(id))
      : workspaceDefaults[k]
  }
  const favorites = read<string[]>(keys.favorites, []),
    lang = localStorageLang()
  const activeKey = keys.prefs + '.active'
  const focus = read(activeKey, 0)
  setDesk({
    active: window.innerWidth > 900 && Number.isInteger(focus) && focus >= 0 && focus < paneCount(prefs.layout) ? focus : 0,
    ready: true,
    prefs,
    workspace,
    lang,
    favorites: Array.isArray(favorites) ? favorites : [],
    compact: window.innerWidth <= 900,
  })
  useDesk.subscribe((next, old) => {
    if (!next.compact && old.active !== next.active) write(activeKey, next.active)
  })
}
function localStorageLang() {
  try {
    const value = localStorage.getItem(LANG_KEY)
    if (value === 'en' || value === 'zh') return value
  } catch {}
  return detectBrowserLang()
}
export function language(lang: Lang) {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {}
  setDesk({ lang })
}
export function preferences(patch: Partial<Preferences>) {
  const prefs = { ...get().prefs, ...patch }
  write(keys.prefs, prefs)
  setDesk({ prefs })
}
export function workspace(patch: Partial<Workspace>) {
  const workspace = { ...get().workspace, ...patch }
  write(keys.workspace, { ...workspace, ...workspace.startupPanels })
  setDesk({ workspace })
}
export function updatePane(patch: Partial<Pane>, index = get().active) {
  if (('range' in patch || 'cutoff' in patch) && !('view' in patch))
    patch = { ...patch, view: undefined }
  preferences({ panes: get().prefs.panes.map((p, i) => (i === index ? { ...p, ...patch } : p)) })
}
export function layout(layout: Layout, focus = false) {
  const { prefs, active } = get(),
    panes = [...prefs.panes]
  let next = Math.min(active, paneCount(layout) - 1)
  if (focus && layout === '1x1') {
    setDesk({ previous: prefs.layout, restoredIndex: active })
    ;[panes[0], panes[active]] = [panes[active], panes[0]]
  } else if (focus) {
    next = Math.min(get().restoredIndex, paneCount(layout) - 1)
    ;[panes[0], panes[next]] = [panes[next], panes[0]]
  } else setDesk({ restoredIndex: 0 })
  setDesk({ active: next })
  preferences({ layout, panes })
  log('jLayout', {
    layout: layout === '3' ? '1+2' : layout === '5' ? '1+4' : layout.replace('x', '×'),
  })
}
export function changeCount(remove?: number) {
  const { prefs, active } = get(),
    count = paneCount(prefs.layout)
  const panes = [...prefs.panes]
  if (remove === undefined) {
    if (count >= layouts.length) return
    preferences({ layout: layouts[count], panes })
    setDesk({ active: count, restoredIndex: 0 })
  } else {
    if (count <= 1 || remove < 0 || remove >= count) return
    const [closed] = panes.splice(remove, 1)
    panes.splice(count - 1, 0, closed)
    setDesk({
      active: Math.min(count - 2, active > remove ? active - 1 : active),
      restoredIndex: 0,
    })
    preferences({ layout: layouts[count - 2], panes })
  }
}
export function swapPanes(from: number, to: number) {
  const { prefs } = get()
  if (from === to || to < 0 || to >= paneCount(prefs.layout)) return
  const panes = [...prefs.panes]
  ;[panes[from], panes[to]] = [panes[to], panes[from]]
  preferences({ panes })
  setDesk({ active: to })
}
export function syncWindow(source: number, view: TimeWindow) {
  const { prefs } = get()
  const panes = prefs.panes.map((p, i) =>
    i === source || i >= paneCount(prefs.layout)
      ? p
      : {
          ...p,
          view: adaptWindow(view, p.period),
          cutoff: '',
          range: -1,
        },
  )
  preferences({ panes })
  log('syncedRange', { n: source + 1 }, true)
}
export function showOverview() {
  const { prefs, active } = get()
  const code = prefs.panes[active].code
  setDesk({ active: 0, restoredIndex: 0, mobile: 'chart' })
  preferences({
    layout: '2x2',
    panes: overviewPanes(code).map((p, i) => ({ ...p, formula: prefs.panes[i].formula })),
  })
}
export function returnToPreset(index: number) {
  const p = get().prefs.panes[index]
  const preset = p.preset ?? 'premium'
  updatePane(
    {
      code: p.presetCode ?? p.code,
      metric: availablePreset(preset, p.period),
    },
    index,
  )
}
// A quote opens the reference premium in the focused pane. The pane's own
// ETF selector keeps its metric. Inactive panes (including hidden ones) never change.
export function selectFund(code: string, keepMetric = false) {
  const { active } = get()
  updatePane(keepMetric ? { code } : { code, metric: 'premium', preset: undefined, presetCode: undefined }, active)
  setDesk({ mobile: 'chart' })
  log('jPaneSym', { n: active + 1, code })
}
export function period(period: Period, first: string) {
  const { active, prefs } = get(),
    p = prefs.panes[active],
    early = !isDaily(period) && p.cutoff && p.cutoff < first
  if (
    p.metric === 'formula' &&
    p.formula &&
    !isDaily(period) &&
    chartProgram(p.formula.expression).needsDaily
  ) {
    log('formulaNav', {}, true)
    return
  }
  updatePane({
    period,
    range: -1,
    metric: !isDaily(period) && dailyOnly(p.metric) ? intradayMetric(p.metric) : p.metric,
    cutoff: early ? '' : p.cutoff,
    view: p.view ? adaptWindow(p.view, period) : undefined,
  })
  if (early) log('olderThanArchive', {}, true)
}
export function favorite(code: string) {
  const old = get().favorites,
    remove = old.includes(code),
    favorites = remove ? old.filter((c) => c !== code) : [...old, code]
  write(keys.favorites, favorites)
  setDesk({ favorites })
  log(remove ? 'favRemoved' : 'favAdded', { code }, true)
}
let timeout: ReturnType<typeof setTimeout>
export function log(key: MessageKey, vars: Log['vars'] = {}, show = false, level = 'INFO') {
  const stamp = new Date(Date.now() + 28800000).toISOString().slice(11, 19)
  const entry = { stamp, level, key, vars }
  setDesk((s) => ({ logs: [entry, ...s.logs].slice(0, 80) }))
  if (show) {
    setDesk({ toast: entry })
    clearTimeout(timeout)
    timeout = setTimeout(() => setDesk({ toast: null }), 3200)
  }
}
