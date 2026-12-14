import { premiumValue } from './formula'
import type { Days, Fund, Session } from './types'

// First trading date in the new share units. Extend this list for other splits in your unadjusted data.
const splitDates: Record<string, string[]> = {
  '513100': ['2022-01-14'],
  '513500': ['2022-03-30'],
  '159941': ['2022-07-05'],
}
export function priceUnitStart(code: string, day: string) {
  return splitDates[code]?.findLast((d) => d <= day) ?? ''
}

export const basisMetric = { iopv: 'premium', nav: 'nav', price: 'price' } as const
export type Basis = keyof typeof basisMetric
export const basisLabel = { iopv: 'metricPremium', nav: 'metricNav', price: 'metricPrice' }
interface Observation {
  date: string
  close: number
  nav?: number
  iopv?: number | null
  time?: string
  fallback?: 'archiveLabel' | 'cachedLabel'
}
export type Series = Map<string, Observation>
export type Books = Record<string, Series>

export function referenceSeries(
  archive: Days,
  recent: Days,
  session?: Session,
  fallback?: Observation['fallback'],
  priceOnly = false,
) {
  const series: Series = new Map()
  for (const days of [archive, recent]) {
    for (const [date, [, , , close, , iopv]] of Object.entries(days)) {
      if ((priceOnly || iopv > 0) && close > 0)
        series.set(date, { date, close, iopv: iopv || null })
    }
  }
  const last = session?.rows.at(-1)
  if (
    session &&
    last &&
    session.date >= (Object.keys(archive).at(-1) || '') &&
    session.date >= (Object.keys(recent).sort().at(-1) || '')
  ) {
    const date = session.date
    // A halted session's last trade can differ from the confirmed daily close.
    // Keep the confirmed observation, without attaching the last trade's timestamp.
    const confirmed = archive[date]
    if (confirmed && (confirmed[3] !== last.price || (!priceOnly && confirmed[5] !== last.iopv)))
      return series
    // Always take price and IOPV from the very same tick.
    if (last.price > 0 && (priceOnly || (last.iopv ?? 0) > 0)) {
      series.set(date, {
        date,
        close: last.price,
        iopv: last.iopv,
        time: last.time,
        fallback,
      })
    } else series.delete(date)
  }
  return series
}

export function navBooks(funds: Fund[]): Books {
  return Object.fromEntries(funds.map((f) => [f.code, f.map]))
}

// Premium books only contain matched rows with a positive denominator.
const rate = (r: Observation) => premiumValue(r)!
export const mean = (xs: number[]) => xs.reduce((s, n) => s + n, 0) / xs.length
export function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b),
    mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
export function metrics(funds: Fund[], day: string, books: Books, priceOnly = false) {
  const minima = new Map<string, number>(),
    counts = new Map<string, number>()
  for (const f of funds) {
    const row = books[f.code]?.get(day)
    if (!priceOnly && row) {
      counts.set(f.benchmark, (counts.get(f.benchmark) ?? 0) + 1)
      minima.set(f.benchmark, Math.min(minima.get(f.benchmark) ?? Infinity, rate(row)))
    }
  }
  return funds.map((f) => {
    const start = priceOnly ? priceUnitStart(f.code, day) : '',
      series = books[f.code],
      row = series?.get(day),
      history = row
        ? [...series.keys()]
            .filter((d) => d >= start && d <= day)
            .sort()
            .slice(-250)
            .map((d) => (priceOnly ? series.get(d)!.close : rate(series.get(d)!)))
        : []
    const prev = history.at(-2),
      premium = !priceOnly && row ? rate(row) : null,
      short = history.slice(-60),
      avg = mean(short),
      sd = Math.sqrt(mean(short.map((v) => (v - avg) ** 2)))
    return {
      f,
      row,
      history: history.slice(-20),
      split: !!row && start === day,
      values: {
        price: row?.close ?? null,
        prevClose: priceOnly ? (prev ?? null) : null,
        reference: priceOnly ? null : (row?.nav ?? row?.iopv ?? null),
        premium,
        delta:
          prev === undefined ? null : priceOnly ? (row!.close / prev - 1) * 100 : premium! - prev,
        avg20: row && (!start || history.length >= 20) ? mean(history.slice(-20)) : null,
        pct1y:
          premium !== null && history.length >= 5
            ? (history.filter((v) => v <= premium).length / history.length) * 100
            : null,
        zscore:
          premium !== null && history.length >= 10 ? (sd > 1e-6 ? (premium - avg) / sd : 0) : null,
        spread:
          premium !== null && (counts.get(f.benchmark) ?? 0) >= 2
            ? premium - minima.get(f.benchmark)!
            : null,
      },
    }
  })
}
export type Quote = ReturnType<typeof metrics>[number]
