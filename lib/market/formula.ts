import type { Bar, Days, Metric, Valuation } from './types'

export interface Formula {
  name?: string
  expression: string
  unit: 'number' | 'percent' | 'yuan' | 'pp'
}

export type Preset = Exclude<Metric, 'formula'>
type Definition = Formula & { nameKey: string }
export const presets = {
  premium: {
    nameKey: 'metricPremium',
    expression: '(etf.close / etf.iopv - 1) * 100',
    unit: 'percent',
  },
  nav: { nameKey: 'metricNav', expression: '(etf.close / etf.nav - 1) * 100', unit: 'percent' },
  priceGap: { nameKey: 'formulaSpread', expression: 'etf.close - etf.iopv', unit: 'yuan' },
  midpoint: { nameKey: 'formulaMid', expression: '(etf.high + etf.low) / 2', unit: 'yuan' },
  price: { nameKey: 'metricPrice', expression: 'etf.close', unit: 'yuan' },
  open: { nameKey: 'metricOpen', expression: 'etf.open', unit: 'yuan' },
  high: { nameKey: 'metricHigh', expression: 'etf.high', unit: 'yuan' },
  low: { nameKey: 'metricLow', expression: 'etf.low', unit: 'yuan' },
  iopv: { nameKey: 'iopv', expression: 'etf.iopv', unit: 'yuan' },
  unitNav: { nameKey: 'nav', expression: 'etf.nav', unit: 'yuan' },
  peerGap: {
    nameKey: 'metricPeer',
    expression: '(etf.close / etf.iopv - 1) * 100 - etf.peermedian',
    unit: 'pp',
  },
  percentile: { nameKey: 'metricPct', expression: 'etf.pct250', unit: 'percent' },
  amount: { nameKey: 'metricAmount', expression: 'etf.amount', unit: 'yuan' },
  volume: { nameKey: 'metricVolume', expression: 'etf.volume', unit: 'number' },
} satisfies Record<Preset, Definition>
export const presetMetrics = Object.keys(presets) as Preset[]
export const examples: Definition[] = [
  presets.premium,
  presets.priceGap,
  presets.midpoint,
  presets.nav,
]
export const fields = [
  'close',
  'open',
  'high',
  'low',
  'volume',
  'amount',
  'iopv',
  'nav',
  'pct250',
  'peermedian',
] as const
export const dailyFields: readonly string[] = ['nav', 'amount', 'pct250', 'peermedian']
type Field = (typeof fields)[number]
export const basicMetrics = presetMetrics.filter(
  (m) => m !== 'percentile' && fields.some((f) => presets[m].expression === 'etf.' + f),
)
export const derivedMetrics = presetMetrics.filter((m) => !basicMetrics.includes(m))
export function bindFormula(formula: Formula, code: string): Formula {
  return {
    unit: formula.unit,
    name: formula.name,
    expression: formula.expression.replace(/\betf\.(?:price\.)?/gi, code + '.'),
  }
}
export function presetFormula(metric: Preset, code: string) {
  return bindFormula(presets[metric], code)
}
export function premiumSpread(a: string, b: string): Formula {
  return {
    expression: '100 * (' + a + '.close / ' + a + '.iopv - ' + b + '.close / ' + b + '.iopv)',
    unit: 'pp',
  }
}

// Derive the localized name from the actual expression, never from the pane's last preset.
const definitions = Object.values(presets)
export function matchDefinition(expression: string): Definition | undefined {
  const compact = (text: string) => text.replace(/\s/g, '').toLowerCase()
  const text = compact(expression)
  const codes = [...new Set(text.match(/\b\d{6}(?=\.[a-z])/g))]
  if (codes.length === 1)
    return definitions.find((d) => compact(bindFormula(d, codes[0]).expression) === text)
  if (codes.length === 2 && text === compact(premiumSpread(codes[0], codes[1]).expression))
    return { ...premiumSpread(codes[0], codes[1]), nameKey: 'formulaPair' }
}
export function formulaNameKey(formula: Formula) {
  const definition = matchDefinition(formula.expression)
  if (definition?.unit === formula.unit) return definition.nameKey
}
type Input = Partial<Pick<Bar, Field>>
type ReadValue = (a: Input, b?: Input) => number
export const maxLength = 240
export type Program = ReturnType<typeof compileFormula>
// Parse once per series. Only literal numbers and whitelisted bar fields can be operands.
export function compileFormula(input: string) {
  if (typeof input !== 'string' || input.length > maxLength) throw Error('formulaLimit')
  const tokens: string[] =
    input.toLowerCase().match(/\d{6}\.[a-z_][\w.]*|\d+(?:\.\d*)?|\.\d+|[a-z_][\w.]*|\S/g) ?? []
  if (tokens.length > 48) throw Error('formulaLimit')
  const codes: string[] = []
  const refs = new Map<string, Set<string>>()
  let i = 0
  function operand(depth: number): ReadValue {
    if (depth > 8) throw Error('formulaLimit')
    const token = tokens[i++]
    if (!token) throw Error('formulaSyntax')
    if (token === '(') {
      const read = expression(depth + 1)
      if (tokens[i++] !== ')') throw Error('formulaSyntax')
      return read
    }
    if (token === '-' || token === '+') {
      const read = operand(depth + 1)
      return token === '-' ? (a, b) => -read(a, b) : read
    }
    const n = Number(token)
    if (Number.isFinite(n)) return () => n
    const match = /^(?:(\d{6})|etf)\.([a-z][a-z0-9.]*)$/.exec(token)
    if (!match) throw Error('formulaSyntax')
    const code = match[1] ?? ''
    const key = (code ? match[2] : match[2].replace(/^price\./, '')) as Field
    if (!fields.includes(key)) throw Error('formulaSyntax')
    if (!refs.has(code)) {
      if (refs.size >= 2) throw Error('formulaSymbols')
      refs.set(code, new Set())
      codes.push(code)
    }
    refs.get(code)!.add(key)
    const second = codes[1] === code
    return (a, b) => {
      const value = (second ? b : a)?.[key]
      if (value == null || ((key === 'nav' || key === 'iopv') && value <= 0)) return NaN
      return value
    }
  }
  function expression(depth: number, minimum = 1): ReadValue {
    let read = operand(depth)
    for (;;) {
      const op = tokens[i]
      const precedence = op === '+' || op === '-' ? 1 : op === '*' || op === '/' ? 2 : 0
      if (precedence < minimum) return read
      i++
      const left = read,
        right = expression(depth, precedence + 1)
      read = (a, b) => {
        const x = left(a, b),
          y = right(a, b)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN
        return op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : y === 0 ? NaN : x / y
      }
    }
  }
  const read = expression(0)
  if (i !== tokens.length) throw Error('formulaSyntax')
  return {
    codes,
    refs,
    needsDaily: codes.some((c) => dailyFields.some((f) => refs.get(c)!.has(f))),
    needsNav: codes.some((c) => refs.get(c)!.has('nav')),
    evaluate(a: Input, b?: Input) {
      const value = read(a, b)
      return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null
    },
  }
}

// Unqualified fields are only for templates and migration of saved workspaces.
export function chartProgram(expression: string) {
  const program = compileFormula(expression)
  if (!program.codes.length || program.codes.includes('')) throw Error('formulaCode')
  return program
}
export function validFormula(formula?: Formula) {
  if (!formula || !['number', 'percent', 'yuan', 'pp'].includes(formula.unit)) return false
  if (formula.name !== undefined && (typeof formula.name !== 'string' || formula.name.length > 32))
    return false
  try {
    compileFormula(formula.expression)
    return true
  } catch {
    return false
  }
}

// The same preset expression projects each price before candle aggregation.
export function candleProjector(metric: 'price' | 'premium' | 'nav', code?: string) {
  const formula = code ? presetFormula(metric, code) : presets[metric]
  const { evaluate } = compileFormula(formula.expression)
  return (price: number, iopv: number | null, nav?: number | null) =>
    evaluate({ close: price, iopv, nav })
}

// Quotes and chart annotations share the same definitions as chart panes.
const quotePremium = compileFormula(presets.premium.expression)
const quoteNav = compileFormula(presets.nav.expression)
export function premiumValue(row: Pick<Input, 'close' | 'nav' | 'iopv'>) {
  return (row.nav !== undefined ? quoteNav : quotePremium).evaluate(row)
}

// Filter before resampling. A late NAV must not remove an entire partial month.
export function formulaDays(
  days: Days,
  nav: Map<string, Valuation>,
  formula: Formula | Program,
  slot = 0,
) {
  const program = 'expression' in formula ? compileFormula(formula.expression) : formula
  const keys = program.refs.get(program.codes[slot])
  const needsNav = keys?.has('nav'),
    needsAmount = keys?.has('amount'),
    needsIopv = keys?.has('iopv') || keys?.has('pct250') || keys?.has('peermedian')
  if (!needsNav && !needsIopv && !needsAmount) return days
  return Object.fromEntries(
    Object.entries(days).filter(([date, bar]) => {
      const matched = nav.get(date)
      return (
        (!needsNav || (matched?.close === bar[3] && matched.nav > 0)) &&
        (!needsIopv || bar[5] > 0) &&
        (!needsAmount || (bar[6] ?? 0) > 0)
      )
    }),
  )
}

export function formulaSeries(bars: Bar[], formula: Formula | Program, peer?: Bar[]) {
  const { evaluate, codes } = 'expression' in formula ? compileFormula(formula.expression) : formula
  const byTime = peer && new Map(peer.map((b) => [b.time, b]))
  const series: Bar[] = []
  for (const b of bars) {
    const other = byTime?.get(b.time)
    if (codes.length > 1 && !other) continue
    const value = evaluate(b, other)
    if (value !== null)
      series.push({
        ...b,
        volume: other ? 0 : b.volume,
        open: value,
        high: value,
        low: value,
        close: value,
      })
  }
  return series
}
