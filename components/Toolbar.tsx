import LanguageSelect from './LanguageSelect'
import { basisMetric } from '@/lib/market/metrics'
import {
  layout,
  showOverview,
  layouts,
  changeCount,
  paneCount,
  preferences,
  useDesk,
  usePreset,
  setDesk,
  period,
  workspace,
  periodName,
  isDaily,
  updatePane,
  log,
  useText,
} from '@/lib/store'
import type { Books } from '@/lib/market/metrics'
import type { Fund, Period } from '@/lib/market/types'
import type { Charts } from './Charts'
import Icon from './Icon'
import { brand } from '@/lib/brand'
export interface Controls {
  funds: Fund[]
  day: string
  dates: string[]
  books: Books
  charts: Charts
}
export function chooseDay(value: string, latest: boolean, funds: Fund[], books: Books) {
  const { active, prefs, basis, compact } = useDesk.getState(),
    code = prefs.panes[active].code
  const matching = prefs.panes
    .slice(0, compact ? 1 : paneCount(prefs.layout))
    .findIndex((p) => p.metric === basisMetric[basis] && p.code === code)
  const target = matching >= 0 ? matching : active
  const chosen =
    funds.find((f) => f.code === code && books[f.code]?.has(value)) ??
    funds.find((f) => books[f.code]?.has(value))
  setDesk({ asOf: latest ? '' : value, dialog: null, active: target })
  if (prefs.panes[target].metric !== 'formula')
    updatePane({
      metric: basisMetric[basis],
      period: 'day',
      cutoff: latest ? '' : value,
      range: -1,
      code: chosen?.code ?? code,
    })
  log('jAsOf', { date: value })
}
export function Ranges({ dialog = false }: { dialog?: boolean }) {
  const cfg = useDesk((s) => s.prefs.panes[s.active]),
    monthly = cfg.period === 'month'
  const index = useDesk((s) => s.active),
    active = usePreset((s) => s.values[index])
  if (!isDaily(cfg.period)) return null
  return (
    <div id={dialog ? 'ranges' : 'quickRanges'} className={dialog ? 'period-grid' : 'tb-ranges'}>
      {(monthly ? [12, 36, 60, 0] : [1, 3, 6, 0]).map((n) => (
        <button
          key={n}
          data-range={n}
          aria-pressed={active === n}
          className={active === n ? 'selected' : ''}
          onClick={() => {
            updatePane({ range: n })
            setDesk({ dialog: null })
          }}
        >
          {!n ? 'ALL' : monthly ? n / 12 + 'Y' : n + 'M'}
        </button>
      ))}
    </div>
  )
}
const periods: Period[] = [0, 1, 5, 15, 60, 'day', 'month']
export default function Toolbar({
  funds,
  day,
  dates,
  books,
  charts,
  busy,
  sync,
  failed,
}: Controls & { busy: boolean; sync: () => void; failed: boolean }) {
  const { t, zh } = useText(),
    { active, prefs, expanded, basis, workspace: w } = useDesk(),
    p = prefs.panes[active]
  const first = funds.find((f) => f.code === p.code)?.minuteHistory.dates[0] ?? '',
    idx = dates.indexOf(day),
    sidebar = w.showMarketWatch || w.showNavigator
  const fullName = zh ? brand.zh : brand.en
  const brandLabel = `${fullName} (${brand.short})`
  function step(n: number) {
    const date = dates[idx + n]
    if (date) chooseDay(date, idx + n === 0, funds, books)
  }
  return (
    <header className="term-toolbar" aria-label="Toolbar">
      <div className="tb-group">
        <a
          className="brand"
          href="#workspace"
          aria-label={brandLabel}
          title={brandLabel}
          onClick={(e) => {
            e.preventDefault()
            setDesk({ benchmark: 'all', watch: false })
          }}
        >
          <img src="/brand.svg" alt="" width="20" height="20" />
          <strong>
            {brand.short}
            {funds[0]?.demo && (zh ? ' · 模拟' : ' · Demo')}
          </strong>
          <span className="hide-sm">{fullName}</span>
        </a>
      </div>
      <div className="tb-sep hide-sm" />
      <div className="tb-group hide-sm" role="group" aria-label="Layout">
        <button
          className="tb-icon-btn"
          id="removePane"
          disabled={prefs.layout === '1x1'}
          title={t('removePane')}
          aria-label={t('removePane')}
          onClick={() => changeCount(active)}
        >
          <Icon name="minus" />
        </button>
        {layouts.map((k) => (
          <button
            key={k}
            className={'tb-btn' + (prefs.layout === k ? ' selected' : '')}
            data-layout-btn={k}
            aria-pressed={prefs.layout === k}
            title={t('tip' + k)}
            onClick={() => layout(k)}
          >
            {k === '3' ? '1+2' : k === '5' ? '1+4' : k.replace('x', '×')}
          </button>
        ))}
        <button
          className="tb-icon-btn"
          id="addPane"
          disabled={paneCount(prefs.layout) >= layouts.length}
          title={t('addPane')}
          aria-label={t('addPane')}
          onClick={() => changeCount()}
        >
          <Icon name="plus" />
        </button>
        <button
          className="tb-btn overview-btn"
          id="showOverview"
          title={t('overviewHint')}
          aria-label={t('overviewHint')}
          onClick={showOverview}
        >
          <Icon name="grid" /> <span>{t('overview')}</span>
        </button>
      </div>
      <div className="tb-sep" />
      <div className="tb-group period-bar" role="group" aria-label="Timeframe">
        {periods.map((n) => (
          <button
            key={n}
            data-period={n}
            aria-pressed={p.period === n}
            className={
              'tb-btn' +
              ([0, 5, 'day'].includes(n) ? '' : ' hide-sm') +
              (p.period === n ? ' selected' : '')
            }
            onClick={() => period(n, first)}
          >
            {periodName(n, t('line'))}
          </button>
        ))}
        <button
          className={'tb-btn' + (periods.includes(p.period) ? '' : ' selected')}
          id="morePeriods"
          aria-haspopup="dialog"
          onClick={() => setDesk({ dialog: 'period' })}
        >
          <span>{periods.includes(p.period) ? t('more') : periodName(p.period, t('line'))}</span>
          <Icon name="chevron-down" />
        </button>
      </div>
      <div className="tb-sep hide-sm" />
      <div className="tb-group hide-sm" role="group" aria-label="Indicators">
        {(['MA', 'EMA', 'BOLL'] as const).map((s) => (
          <button
            key={s}
            className={'tb-btn' + (prefs.study === s ? ' selected' : '')}
            data-study={s}
            aria-pressed={prefs.study === s}
            onClick={() => preferences({ study: s === prefs.study ? '' : s })}
          >
            {s}
          </button>
        ))}
        <button
          className={'tb-btn' + (prefs.volume ? ' selected' : '')}
          id="volumeSwitch"
          title={t('priceActivity')}
          aria-label={t('priceActivity')}
          aria-pressed={prefs.volume}
          onClick={() => preferences({ volume: !prefs.volume })}
        >
          {prefs.activity === 'volume' ? 'VOL' : 'AMT'}
        </button>
      </div>
      <div className="tb-sep hide-md" />
      <div className="tb-group hide-md" role="group" aria-label="Range">
        <Ranges />
        <button
          className="tb-icon-btn hide-xl"
          id="zoomOut"
          aria-label="Zoom out"
          onClick={() => charts.active?.zoom(1.45)}
        >
          <Icon name="minus" />
        </button>
        <button
          className="tb-icon-btn hide-xl"
          id="zoomIn"
          aria-label="Zoom in"
          onClick={() => charts.active?.zoom(1 / 1.45)}
        >
          <Icon name="plus" />
        </button>
        <button
          className="tb-icon-btn"
          id="resetView"
          aria-label="Reset view"
          onClick={() =>
            p.view || (isDaily(p.period) && p.range >= 0)
              ? updatePane({ range: -1 })
              : charts.active?.resetView()
          }
        >
          <Icon name="reset" />
        </button>
        <button
          className="tb-btn"
          id="minuteDate"
          aria-haspopup="dialog"
          onClick={() => {
            if (charts.dates.get(active)?.length) setDesk({ dialog: 'cutoff' })
          }}
        >
          <Icon name="calendar" />
          <span>{p.view ? t('cutoff') : p.cutoff || t('latest')}</span>
        </button>
      </div>
      <div className="tb-spacer" />
      <div className="tb-group hide-sm">
        <div
          className="date-stepper"
          role="group"
          aria-label={t(basis === 'nav' ? 'valDate' : 'tradeDate')}
        >
          <button
            className="tb-icon-btn"
            id="prevTradeDay"
            aria-label="Previous day"
            disabled={idx < 0 || idx === dates.length - 1}
            onClick={() => step(1)}
          >
            <Icon name="chevron-left" />
          </button>
          <button
            className="tb-btn date-btn"
            id="asOf"
            aria-haspopup="dialog"
            disabled={!day}
            onClick={() => setDesk({ dialog: 'valuation' })}
          >
            <Icon name="calendar" />
            <strong id="dateLabel">{day || t(failed ? 'loadFailed' : 'loading')}</strong>
          </button>
          <button
            className="tb-icon-btn"
            id="nextTradeDay"
            aria-label="Next day"
            disabled={idx <= 0}
            onClick={() => step(-1)}
          >
            <Icon name="chevron-right" />
          </button>
        </div>
      </div>
      <div className="tb-sep hide-sm" />
      <div className="tb-group">
        <button
          className="tb-btn accent-btn"
          data-action="customize"
          title={t('tipCustomize')}
          onClick={() => setDesk({ dialog: 'customize' })}
        >
          <Icon name="columns" />
          <span className="hide-sm">{t('columns')}</span>
        </button>
        <LanguageSelect />
        <button
          className={'tb-icon-btn hide-sm' + (sidebar ? ' selected' : '')}
          id="toggleSidebarBtn"
          title={t('tipSidebar')}
          aria-label={t('tipSidebar')}
          aria-pressed={sidebar}
          onClick={() =>
            workspace({
              showMarketWatch:
                !sidebar && (w.startupPanels.showMarketWatch || !w.startupPanels.showNavigator),
              showNavigator: !sidebar && w.startupPanels.showNavigator,
            })
          }
        >
          <Icon name="list" />
        </button>
        <button
          className={'tb-icon-btn hide-sm' + (w.showToolbox ? ' selected' : '')}
          id="toggleToolboxBtn"
          title={t('tipToolbox')}
          aria-label={t('tipToolbox')}
          aria-pressed={w.showToolbox}
          onClick={() => workspace({ showToolbox: !w.showToolbox })}
        >
          <Icon name="terminal" />
        </button>
        <button
          className="tb-icon-btn hide-sm"
          id="expand"
          title={t(expanded ? 'tipCollapse' : 'tipExpand')}
          aria-label={t(expanded ? 'tipCollapse' : 'tipExpand')}
          onClick={() => setDesk({ expanded: !expanded })}
        >
          <Icon name={expanded ? 'collapse' : 'expand'} />
        </button>
        <button
          className="tb-icon-btn"
          id="chartOptions"
          title={t('tipSettings')}
          aria-label={t('tipSettings')}
          onClick={() => setDesk({ dialog: 'settings' })}
        >
          <Icon name="sliders" />
        </button>
        <button
          className={'tb-icon-btn' + (busy ? ' spinning' : '')}
          id="refresh"
          title={t('tipRefresh')}
          aria-label={t('tipRefresh')}
          disabled={busy}
          onClick={sync}
        >
          <Icon name="refresh" />
        </button>
      </div>
    </header>
  )
}
