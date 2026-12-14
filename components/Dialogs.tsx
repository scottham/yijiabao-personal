import LanguageSelect from './LanguageSelect'
import { useEffect, useRef, useState, Fragment } from 'react'
import {
  fields,
  defaults,
  log,
  period,
  periodName,
  preferences,
  useText,
  workspace,
  workspaceDefaults,
  language,
  useDesk,
  setDesk,
  updatePane,
  isDaily,
} from '@/lib/store'
import { adaptWindow } from '@/lib/charts/window'
import type { Fund, Period } from '@/lib/market/types'
import { dailyNavLink, dayCandleUrl, historicalMinuteUrl } from '@/lib/market/links'
import { hasPeers } from '@/lib/market/context'
import { Ranges, chooseDay, type Controls } from './Toolbar'
import {
  chartProgram,
  formulaNameKey,
  matchDefinition,
  fields as formulaFields,
  dailyFields,
  presetFormula,
  premiumSpread,
  bindFormula,
  examples,
  type Formula,
} from '@/lib/market/formula'
import { columnLabel } from './Quotes'
import { quoteColumns } from '@/lib/market/columns'
import Icon from './Icon'
const close = () => setDesk({ dialog: null })
function Title({ id, title, closeId }: { id?: string; title: string; closeId?: string }) {
  return (
    <div className="dialog-top">
      <h2 id={id}>{title}</h2>
      <button
        type="button"
        className="icon-btn"
        id={closeId}
        data-dismiss=""
        aria-label="Close"
        onClick={close}
      >
        <Icon name="x" />
      </button>
    </div>
  )
}
function Periods({ funds }: { funds: Fund[] }) {
  const { t } = useText(),
    cfg = useDesk((s) => s.prefs.panes[s.active]),
    cur = cfg.period
  const builtins = [1, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120, 240],
    mins = [...new Set([...builtins, ...(typeof cur === 'number' && cur ? [cur] : [])])].sort(
      (a, b) => a - b,
    )
  const choices: Period[] = [0, ...mins, 'day', 'month']
  const select = (n: Period) => {
    period(n, funds.find((f) => f.code === cfg.code)?.minuteHistory.dates[0] ?? '')
    close()
  }
  return (
    <>
      <Title title={t('periodTitle')} id="periodTitle" />
      <div id="periodGrid" className="period-grid">
        {choices.map((n) => (
          <button key={n} data-choice={n} aria-pressed={n === cur} onClick={() => select(n)}>
            {periodName(n, t('line'))}
          </button>
        ))}
      </div>
      <form
        id="customPeriod"
        onSubmit={(e) => {
          e.preventDefault()
          select(Number(new FormData(e.currentTarget).get('customMinutes')))
        }}
      >
        <label htmlFor="customMinutes">{t('custom')}</label>
        <input
          id="customMinutes"
          name="customMinutes"
          defaultValue={typeof cur === 'number' && cur && !builtins.includes(cur) ? cur : ''}
          type="number"
          min="1"
          max="240"
          step="1"
          required
          placeholder="1 – 240"
        />
        <span>{t('minutesUnit')}</span>
        <button className="apply">{t('apply')}</button>
      </form>
      {isDaily(cur) && (
        <div id="rangeBox">
          <h3>{t('quickRange')}</h3>
          <Ranges dialog />
        </div>
      )}
    </>
  )
}
function Settings() {
  const { t } = useText(),
    { prefs: s, workspace: w, compact } = useDesk()
  const [reset, setReset] = useState(0),
    p = reset ? defaults : s,
    panels = reset ? workspaceDefaults.startupPanels : w.startupPanels
  return (
    <form
      id="studyForm"
      key={reset}
      onInput={(e) => {
        for (const el of e.currentTarget.querySelectorAll('input')) el.setCustomValidity('')
      }}
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget),
          periods = fd.getAll('ma').map(Number)
        const dup = periods.findIndex((n, i) => periods.indexOf(n) !== i)
        if (dup >= 0) {
          const el = e.currentTarget.querySelectorAll<HTMLInputElement>('[name=ma]')[dup]
          el.setCustomValidity(t('dupPeriod'))
          el.reportValidity()
          return
        }
        preferences({
          periods,
          theme: fd.get('theme') === 'light' ? 'light' : 'dark',
          palette: fd.get('palette') === 'global' ? 'global' : 'cn',
        })
        const startupPanels = {
          ...w.startupPanels,
          showNavigator: fd.has('showNavigator'),
          ...(!compact && {
            showMarketWatch: fd.has('showMarketWatch'),
            showToolbox: fd.has('showToolbox'),
          }),
        }
        workspace({ startupPanels, ...startupPanels })
        language(fd.get('lang') === 'zh' ? 'zh' : 'en')
        close()
      }}
    >
      <Title title={t('settingsTitle')} id="settingsTitle" />
      <fieldset>
        <legend>{t('maPeriods')}</legend>
        <div className="setting-row">
          {p.periods.map((n, i) => (
            <input
              key={i}
              aria-label={'MA ' + (i + 1)}
              type="number"
              required
              min="2"
              max="250"
              name="ma"
              defaultValue={n}
            />
          ))}
        </div>
      </fieldset>
      {(
        [
          ['palette', p.palette, ['cn', 'global'], [t('paletteCn'), t('paletteGlobal')]],
          ['theme', p.theme, ['dark', 'light'], [t('themeDark'), t('themeLight')]],
        ] as const
      ).map(([name, selected, values, labels]) => (
        <fieldset key={name}>
          <legend>{t(name + 'Legend')}</legend>
          <div className="setting-row palette-row">
            {values.map((v, i) => (
              <label key={v} className="radio-card">
                <input type="radio" name={name} value={v} defaultChecked={v === selected} />{' '}
                <span>{labels[i]}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <fieldset>
        <legend>{t('langLegend')}</legend>
        <LanguageSelect inSettings />
      </fieldset>
      <fieldset>
        <legend>{t('custPanels')}</legend>
        <div className="cust-checks">
          {(
            [
              ['showMarketWatch', 'custMwPane'],
              ['showNavigator', 'custNavPane'],
              ['showToolbox', 'custTbPane'],
            ] as const
          ).map(([name, label]) =>
            !compact || name === 'showNavigator' ? (
              <label key={name}>
                <input name={name} type="checkbox" defaultChecked={panels[name]} />
                {t(label)}
              </label>
            ) : null,
          )}
        </div>
      </fieldset>
      <div className="dialog-actions">
        <button type="button" id="resetStudies" onClick={() => setReset((i) => i + 1)}>
          {t('resetDefault')}
        </button>
        <button className="apply">{t('save')}</button>
      </div>
    </form>
  )
}
const chartLabels = {
  swings: 'hudSwings',
  meanLine: 'hudMean',
  zeroLine: 'hudZero',
} satisfies Record<keyof typeof fields, string>

const chartKeys = Object.keys(chartLabels) as (keyof typeof fields)[]

function DisplayGroup({
  title,
  name,
  options,
  selected,
  onChange,
  label,
}: {
  title: string
  name: string
  options: string[]
  selected: string[]
  onChange: (keys: string[]) => void
  label: (key: string) => string
}) {
  const { t } = useText()
  const count = options.filter((key) => selected.includes(key)).length
  const all = count === options.length
  return (
    <fieldset className="display-group">
      <legend>
        {title}{' '}
        <span>
          {count} / {options.length}
        </span>
      </legend>
      {options.length > 1 && (
        <button type="button" className="group-action" onClick={() => onChange(all ? [] : options)}>
          {t(all ? 'clearGroup' : 'selectGroup')}
        </button>
      )}
      <div className="cust-checks">
        {options.map((key) => (
          <label key={key}>
            <input
              type="checkbox"
              name={name}
              value={key}
              checked={selected.includes(key)}
              onChange={(e) =>
                onChange(
                  options.filter((k) => (k === key ? e.target.checked : selected.includes(k))),
                )
              }
            />
            {label(key)}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Customize() {
  const { t, zh } = useText()
  const { prefs, workspace: w, basis } = useDesk()
  const price = basis === 'price'
  const mwKey = price ? 'mwPriceCols' : 'mwCols',
    tbKey = price ? 'tbPriceCols' : 'tbCols'
  const market = quoteColumns[mwKey].extra,
    table = quoteColumns[tbKey].extra
  const [mw, setMw] = useState(w[mwKey])
  const [tb, setTb] = useState(w[tbKey])
  const [chart, setChart] = useState<string[]>(() => chartKeys.filter((k) => prefs.chartFields[k]))
  function selectAll(checked: boolean) {
    setMw(checked ? market : [])
    setTb(checked ? table : [])
    setChart(checked ? chartKeys : [])
  }
  function reset() {
    setMw(workspaceDefaults[mwKey])
    setTb(workspaceDefaults[tbKey])
    setChart(chartKeys.filter((k) => fields[k]))
  }
  const title = (key: string) => t(columnLabel(key, basis))
  return (
    <div id="customizeBody">
      <Title title={t('custTitle')} closeId="closeCustomize" />
      <form
        id="customizeForm"
        className="cust-form"
        onSubmit={(e) => {
          e.preventDefault()
          workspace({ [mwKey]: mw, [tbKey]: tb })
          const chartFields = { ...fields }
          for (const key of chartKeys) chartFields[key] = chart.includes(key)
          preferences({ chartFields })
          close()
          log('wsSavedToast')
        }}
      >
        <p className="display-help">
          {t('fixedQuotes', {
            columns: [t('symbol'), ...quoteColumns[mwKey].core.map(title)].join(zh ? '、' : ', '),
          })}
        </p>
        <DisplayGroup
          title={t('custMwCols')}
          name="mwCols"
          options={market}
          selected={mw}
          onChange={setMw}
          label={title}
        />
        <DisplayGroup
          title={t('custTbCols')}
          name="tbCols"
          options={table}
          selected={tb}
          onChange={setTb}
          label={title}
        />
        <DisplayGroup
          title={t('custHud')}
          name="chartFields"
          options={chartKeys}
          selected={chart}
          onChange={setChart}
          label={(key) => t(chartLabels[key as keyof typeof fields])}
        />
        <div className="dialog-actions">
          <button type="button" id="selectAllFields" onClick={() => selectAll(true)}>
            {t('selectAll')}
          </button>
          <button type="button" id="clearAllFields" onClick={() => selectAll(false)}>
            {t('clearAll')}
          </button>
          <button type="button" id="resetWorkspaceBtn" onClick={reset}>
            {t('resetDefault')}
          </button>
          <button className="apply">{t('apply')}</button>
        </div>
      </form>
    </div>
  )
}
function FormulaForm({ funds }: { funds: Fund[] }) {
  const { active, prefs } = useDesk()
  const p = prefs.panes[active],
    { t, fundShort } = useText()
  const custom = p.metric === 'formula'
  const preset = p.metric === 'formula' ? (p.preset ?? 'premium') : p.metric
  const presetCode = custom ? (p.presetCode ?? p.code) : p.code
  const original = presetFormula(
    preset === 'peerGap' && !hasPeers(presetCode, funds) ? 'percentile' : preset,
    presetCode,
  )
  const [draft, setDraft] = useState<Formula>(custom ? p.formula! : original)
  const [code, setCode] = useState(p.code)
  const [copied, setCopied] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const daily = isDaily(p.period)
  const fund = (id: string) => funds.find((f) => f.code === id)
  const other =
    funds.find((f) => f.code !== p.code && f.benchmark === fund(p.code)?.benchmark) ??
    funds.find((f) => f.code !== p.code)
  let error = '',
    unknown = '',
    codes: string[] = []
  try {
    const program = chartProgram(draft.expression)
    codes = program.codes
    unknown = codes.find((id) => !fund(id)) ?? ''
    if (unknown) error = 'formulaUnknown'
    else if (program.needsDaily && !daily) error = 'formulaNav'
    else if (codes.some((id) => program.refs.get(id)?.has('peermedian') && !hasPeers(id, funds)))
      error = 'noPeer'
  } catch (e) {
    error = e instanceof Error ? e.message : 'formulaSyntax'
  }
  useEffect(() => {
    setCopied(false)
  }, [draft.expression])
  function editExpression(expression: string) {
    const unit = matchDefinition(expression)?.unit ?? draft.unit
    setDraft({ ...draft, expression, unit })
  }
  function insert(field: string) {
    const node = input.current!
    const start = node.selectionStart,
      end = node.selectionEnd
    const expression = draft.expression.slice(0, start) + field + draft.expression.slice(end)
    editExpression(expression)
    node.focus()
    requestAnimationFrame(() => node.setSelectionRange(start + field.length, start + field.length))
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft.expression)
      setCopied(true)
    } catch {
      input.current?.focus()
      input.current?.select()
    }
  }
  const autoName = !error && formulaNameKey(draft)
  const templates = examples.map((example) => bindFormula(example, code))
  if (other) templates.push(premiumSpread(p.code, code === p.code ? other.code : code))
  return (
    <>
      <Title
        title={
          '#' + (active + 1) + ' · ' + t('formulaTitle') + ' · ' + periodName(p.period, t('line'))
        }
      />
      <form
        id="formulaForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (error) return
          updatePane(
            {
              metric: 'formula',
              preset,
              presetCode,
              code: codes[0],
              formula: {
                ...draft,
                name: draft.name?.trim() || undefined,
                expression: draft.expression.trim(),
              },
            },
            active,
          )
          close()
        }}
      >
        <div className="formula-top">
          <button type="button" title={original.expression} onClick={() => setDraft(original)}>
            {t('loadPreset')}
          </button>
          {p.formula && (
            <button type="button" onClick={() => setDraft(p.formula!)}>
              {t('lastFormula')}
            </button>
          )}
          <button type="button" onClick={copy}>
            {t(copied ? 'copied' : 'copyFormula')}
          </button>
        </div>
        <textarea
          name="expression"
          ref={input}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label={t('formulaTitle')}
          aria-invalid={!!error}
          rows={3}
          value={draft.expression}
          onChange={(e) => editExpression(e.target.value)}
        />
        {error ? (
          <p className="formula-deps" role="alert">
            {t(error, { code: unknown })}
          </p>
        ) : (
          <div className="formula-deps">
            {codes.map((id) => (
              <span key={id}>
                <b>{id}</b> {fundShort(fund(id)!)}
              </span>
            ))}
          </div>
        )}
        <div className="formula-meta">
          <input
            type="text"
            name="name"
            maxLength={32}
            aria-label={t('formulaName')}
            placeholder={t('formulaName')}
            value={draft.name ?? (autoName ? t(autoName) : '')}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <label>
            {t('formulaUnit')}
            <select
              name="unit"
              value={draft.unit}
              onChange={(e) => setDraft({ ...draft, unit: e.target.value as Formula['unit'] })}
            >
              {(['number', 'percent', 'yuan', 'pp'] as const).map((unit, i) => (
                <option key={unit} value={unit}>
                  {[t('numberUnit'), '%', '¥', 'pp'][i]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="formula-chips formula-ops">
          {[' + ', ' - ', ' * ', ' / ', '(', ')', '100'].map((op) => (
            <button
              type="button"
              key={op}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insert(op)}
            >
              {op}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setDraft({ ...draft, expression: '' })
              input.current?.focus()
            }}
          >
            {t('clearExpression')}
          </button>
        </div>
        <fieldset>
          <div className="formula-picker">
            <label htmlFor="formulaFund">{t('insertField')}</label>
            <select
              id="formulaFund"
              name="instrument"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            >
              {funds.map((f) => (
                <option key={f.code} value={f.code}>
                  {f.code} {fundShort(f)}
                </option>
              ))}
            </select>
          </div>
          <div className="formula-chips">
            {formulaFields.map((field) => (
              <button
                type="button"
                key={field}
                data-field={field}
                title={code + '.' + field}
                disabled={dailyFields.includes(field) && !daily}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(code + '.' + field)}
              >
                {field}
              </button>
            ))}
          </div>
          {codes.length > 0 && !codes.includes(code) && (
            <div className="formula-replace">
              {codes.map((id) => (
                <button
                  type="button"
                  key={id}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      expression: draft.expression.replace(
                        /\b(\d{6})\.(?=[a-z])/gi,
                        (token, symbol) => (symbol === id ? code + '.' : token),
                      ),
                    })
                  }
                >
                  {t('replaceSymbol', { from: id, to: code })}
                </button>
              ))}
            </div>
          )}
        </fieldset>
        <fieldset>
          <legend>{t('formulaExamples')}</legend>
          <div className="formula-chips">
            {templates.map((example, i) => (
              <button
                key={i}
                type="button"
                title={example.expression}
                disabled={i === 3 && !daily}
                onClick={() => setDraft(example)}
              >
                {t(examples[i]?.nameKey ?? 'formulaPair')}
              </button>
            ))}
          </div>
        </fieldset>
        <p>{t('formulaHelp')}</p>
        <div className="dialog-actions">
          <button type="button" onClick={close}>
            {t('cancelFormula')}
          </button>
          <button className="apply" disabled={!!error}>
            {t('applyFormula')}
          </button>
        </div>
      </form>
    </>
  )
}
function WindowForm({ charts }: Controls) {
  const { active, prefs } = useDesk()
  const p = prefs.panes[active],
    { t } = useText(),
    daily = isDaily(p.period)
  const dates = charts.dates.get(active) ?? []
  const [range, setRange] = useState(
    () =>
      charts.windows.get(active) ??
      p.view ??
      adaptWindow({ from: dates[0] ?? '', to: dates[0] ?? '' }, p.period),
  )
  const [editing, setEditing] = useState<'from' | 'to'>('from')
  const [error, setError] = useState('')
  const [anchor, setAnchor] = useState('')
  const selected = range[editing].slice(0, 10)
  const start = range.from.slice(0, 10),
    end = range.to.slice(0, 10)
  function change(k: 'from' | 'to', v: string) {
    setError('')
    setRange({ ...range, [k]: v.replace(' ', 'T') })
  }
  return (
    <>
      <Title title={'#' + (active + 1) + ' · ' + t('pickRange') + ' · UTC+8'} />
      <form
        id="windowForm"
        onSubmit={(e) => {
          e.preventDefault()
          const { from, to } = range
          const valid = (v: string) =>
            dates.includes(v.slice(0, 10)) &&
            (daily ? v.length === 10 : /^T([01]\d|2[0-3]):[0-5]\d$/.test(v.slice(10)))
          if (!valid(from) || !valid(to)) {
            setError(t('badDate'))
            return
          }
          if (from > to) {
            setError(t('badRange'))
            return
          }
          updatePane({ range: -1, cutoff: '', view: { from, to } }, active)
          close()
        }}
      >
        {(['from', 'to'] as const).map((k) => (
          <label key={k} className={editing === k ? 'editing' : ''}>
            {t(k)}
            <span>
              <Icon name="calendar" />
              <input
                name={k}
                required
                placeholder={daily ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm'}
                value={range[k].replace('T', ' ')}
                onFocus={() => {
                  setAnchor('')
                  setEditing(k)
                }}
                onClick={() => setEditing(k)}
                onChange={(e) => {
                  setAnchor('')
                  change(k, e.target.value)
                }}
              />
            </span>
          </label>
        ))}
        <DayPicker
          anchor={anchor}
          items={dates}
          selected={selected}
          start={start}
          end={end}
          latestLabel={t('calLatestDay')}
          pick={(date) => {
            change(
              editing,
              date +
                (daily
                  ? ''
                  : range[editing].slice(10) || (editing === 'from' ? 'T09:30' : 'T15:00')),
            )
            setAnchor(date)
            if (editing === 'from') setEditing('to')
          }}
        />
        <p>{t('rangeHelp')}</p>
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => {
              updatePane({ range: -1, cutoff: '' }, active)
              close()
            }}
          >
            {t('toLatest')}
          </button>
          <button type="submit" className="apply">
            {t('apply')}
          </button>
        </div>
      </form>
    </>
  )
}

function Calendar({ funds, day, dates, charts, books }: Controls) {
  const { t } = useText(),
    { active, prefs, dialog, basis } = useDesk(),
    p = prefs.panes[active]
  const pane = dialog === 'cutoff'
  const items = pane ? (charts.dates.get(active) ?? []) : dates
  const selected = pane ? p.cutoff || items[0] : day
  const title = pane
    ? p.period
      ? 'calPaneCutoff'
      : 'calIntradayTitle'
    : basis === 'nav'
      ? 'calCloseTitle'
      : 'tradeDate'
  function pick(value: string, latest = false) {
    if (!pane) {
      chooseDay(value, latest, funds, books)
      return
    }
    updatePane({ cutoff: latest ? '' : value })
    log(latest ? 'jLatest' : 'jCutoff', { n: active + 1, date: value })
    close()
  }
  return (
    <>
      <Title title={t(title, { n: active + 1 })} id="calendarTitle" closeId="closeCalendar" />
      <DayPicker
        items={items}
        selected={selected}
        pick={pick}
        latestLabel={t(
          pane && !p.period
            ? 'calLatestMin'
            : !pane && basis === 'nav'
              ? 'calLatestNav'
              : 'calLatestDay',
        )}
      />
    </>
  )
}

function DayPicker({
  anchor,
  items,
  selected,
  start,
  end,
  pick,
  latestLabel,
}: {
  anchor?: string
  items: string[]
  selected: string
  start?: string
  end?: string
  pick: (value: string, latest?: boolean) => void
  latestLabel: string
}) {
  const { t, zh, weekdays } = useText()
  const initial = (anchor || (items.includes(selected) ? selected : (items[0] ?? ''))).slice(0, 7)
  const [month, setMonth] = useState(initial)
  useEffect(() => setMonth(initial), [initial])
  if (!items.length || !month) return <p>{t('noWindow')}</p>
  const first = items.at(-1)!.slice(0, 7),
    last = items[0].slice(0, 7)
  const [y, m] = month.split('-').map(Number)
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate(),
    offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
  function change(year: number, mo: number) {
    const d = new Date(Date.UTC(year, mo - 1, 1)).toISOString().slice(0, 7)
    setMonth(d < first ? first : d > last ? last : d)
  }
  return (
    <>
      <div className="calendar-nav">
        <button
          type="button"
          className="month-move"
          id="prevMonth"
          disabled={month <= first}
          onClick={() => change(y, m - 1)}
          aria-label="Previous month"
        >
          ‹
        </button>
        <div className="month-select">
          <select
            id="calYear"
            aria-label="Year"
            value={y}
            onChange={(e) => change(Number(e.target.value), m)}
          >
            {Array.from(
              { length: Number(last.slice(0, 4)) - Number(first.slice(0, 4)) + 1 },
              (_, i) => Number(last.slice(0, 4)) - i,
            ).map((year) => (
              <option key={year} value={year}>
                {year}
                {t('yearSuffix')}
              </option>
            ))}
          </select>
          <select
            id="calMonth"
            aria-label="Month"
            value={m}
            onChange={(e) => change(y, Number(e.target.value))}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => {
              const key = y + '-' + String(n).padStart(2, '0')
              return key >= first && key <= last ? (
                <option key={n} value={n}>
                  {zh
                    ? n + t('monthSuffix')
                    : new Date(y, n - 1, 1).toLocaleString('en', { month: 'short' })}
                </option>
              ) : null
            })}
          </select>
        </div>
        <button
          type="button"
          className="month-move"
          id="nextMonth"
          disabled={month >= last}
          onClick={() => change(y, m + 1)}
          aria-label="Next month"
        >
          ›
        </button>
      </div>
      <div className="weekdays" id="calWeekdays" aria-hidden="true">
        {weekdays.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="month-days" id="monthDays">
        {Array.from({ length: offset }, (_, i) => (
          <span key={i} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const date = month + '-' + String(i + 1).padStart(2, '0')
          return (
            <button
              type="button"
              key={date}
              data-pick={date}
              aria-label={date}
              aria-pressed={date === selected}
              data-endpoint={date === start || date === end}
              className={start && end && date >= start && date <= end ? 'in-range' : ''}
              disabled={!items.includes(date)}
              onClick={() => pick(date)}
            >
              {i + 1}
            </button>
          )
        })}
      </div>
      <div className="calendar-foot">
        <button type="button" id="firstDay" onClick={() => pick(items.at(-1)!)}>
          {t('calFirstDay')}
        </button>
        <button type="button" id="latestDay" onClick={() => pick(items[0], true)}>
          {latestLabel}
        </button>
      </div>
    </>
  )
}
function Sources({ funds, day }: Pick<Controls, 'funds' | 'day'>) {
  const { t, zh, benchLabel, label, exFull } = useText()
  if (!funds.length) return null
  const m = funds[0].minuteHistory,
    loc = zh ? 'zh-CN' : 'en-US'
  return (
    <div id="sourceBody">
      <Title title={t('srcTitle')} closeId="closeSources" />
      <div className="method">
        <p className="source-intro">
          {t('srcSummary', {
            n: funds.length,
            first: funds.map((f) => f.rows[0].date).sort()[0],
            last: funds
              .map((f) => f.rows.at(-1)!.date)
              .sort()
              .at(-1),
            rows: funds.reduce((s, f) => s + f.rows.length, 0).toLocaleString(loc),
            mFirst: m.dates[0],
            mLast: m.dates.at(-1),
            mins: funds.reduce((s, f) => s + f.minuteHistory.count, 0).toLocaleString(loc),
          })}
        </p>
        <div className="formula">
          {t('srcFormulaMin')}
          <br />
          {t('srcFormulaClose')}
        </div>
        <dl className="fields">
          {[
            'Price',
            'Iopv',
            'Nav',
            'Session',
            'Ohlc',
            'Delta',
            'Stats',
            'Z',
            'Spread',
            'Volume',
            'Ind',
            'Boll',
            'Formula',
          ].map((k) => (
            <Fragment key={k}>
              <dt>{t('srcSpec' + k)}</dt>
              <dd>{t('srcSpec' + k + 'Val')}</dd>
            </Fragment>
          ))}
        </dl>
        <h3>{t('srcFundsTitle')}</h3>
        {funds.map((f) => {
          const first = f.rows[0].date,
            pending = f.navPendingCount ?? 0,
            raw = f.historyNavRaw || f.navQueries?.[0]
          const links = f.demo
            ? {}
            : {
                DayK: dayCandleUrl(f),
                Nav: f.fundUrl,
                Csrc: f.navDisclosurePage,
                ExNav: f.historyNavSource !== f.fundUrl && f.historyNavSource,
                RawNav: f.navHistoryMethod !== 'POST' && raw !== f.fundUrl && raw,
                DayNav: f.navEvidence?.[day] ?? (f.map.has(day) && dailyNavLink(f, day)),
                Split: f.excludedDates?.[0]?.source,
                LastMin: historicalMinuteUrl(f, f.minuteHistory.dates.at(-1)!),
                FirstMin: historicalMinuteUrl(f, f.minuteHistory.dates[0]),
              }
          return (
            <details key={f.code} className="source-row provenance">
              <summary>
                <span>
                  {label(f)} <small>{f.code}</small>
                  {pending > 0 && (
                    <small className="hud-fallback"> · {t('pendingNav', { n: pending })}</small>
                  )}
                </span>
                <small>{t('srcSince', { date: first })}</small>
              </summary>
              <p>
                {benchLabel(f.benchmark)} · {exFull(f.exchange)} · {f.listingDate} · {first}–
                {f.rows.at(-1)!.date} ({f.rows.length})
              </p>
              <div className="sources-links">
                {Object.entries(links).map(([k, url]) =>
                  url && /^https?:\/\//.test(url) ? (
                    <a key={k} href={url} target="_blank" rel="noopener">
                      {t('srcLink' + k)}
                    </a>
                  ) : null,
                )}
              </div>
            </details>
          )
        })}
      </div>
    </div>
  )
}
export default function Dialogs(props: Controls & { all: Fund[] }) {
  const d = useDesk((s) => s.dialog),
    ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dlg = ref.current
    if (dlg && !dlg.open) dlg.showModal()
  }, [d])
  if (!d) return null
  const cal = d === 'valuation' || d === 'cutoff',
    id = cal ? 'calendar' : d === 'sources' ? d : d + 'Dialog'
  return (
    <dialog
      key={d}
      ref={ref}
      id={id}
      aria-label={d}
      className={
        cal || d === 'sources'
          ? ''
          : d === 'customize'
            ? 'chart-dialog customize-dialog'
            : 'chart-dialog'
      }
      onCancel={close}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          close()
      }}
    >
      {cal ? (
        <Calendar {...props} />
      ) : d === 'formula' ? (
        <FormulaForm funds={props.all} />
      ) : d === 'window' ? (
        <WindowForm {...props} />
      ) : d === 'settings' ? (
        <Settings />
      ) : d === 'customize' ? (
        <Customize />
      ) : d === 'period' ? (
        <Periods funds={props.funds} />
      ) : (
        <Sources {...props} funds={props.all} />
      )}
    </dialog>
  )
}
