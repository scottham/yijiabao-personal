import { dailyContext } from '../market/context'
import { chartProgram, presetFormula, formulaSeries } from '../market/formula'
import { useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { archive, intraday, snapshots } from '../market/api'
import type { Bar, Fund, Days, Sessions, Session } from '../market/types'
import {
  aggregateSession,
  calendarBars,
  marketStamp,
  eligibleDays,
  commonMinutes,
} from '../market/study'
import { dayCandleUrl, historicalMinuteUrl } from '../market/links'
import { isDaily, type Pane } from '../store'

import { referenceSeries, type Books } from '../market/metrics'
import { newest } from '../market/live'

function historyQuery(code: string, daily: boolean) {
  return {
    queryKey: ['archive', code, daily ? 'days' : 'minutes'],
    queryFn: () => archive(code, daily),
    staleTime: Infinity,
  }
}
function sessionQuery(client: QueryClient, code: string, cutoff = '') {
  const queryKey = ['live', code, 'line', cutoff]
  return {
    queryKey,
    queryFn: async () => {
      const next = await intraday(code, cutoff)
      return newest(client.getQueryData(queryKey), next)!
    },
    staleTime: Infinity,
    retry: false,
  }
}
const dailyData = (results: { data?: Days | Sessions }[]) =>
  results.map((r) => r.data as Days | undefined)
const sessionData = (results: { data?: Session; isError: boolean }[]) =>
  results.map((r) => ({ session: r.data, failed: r.isError }))

// The chart and the screener share requests and cached sessions by symbol.
export function useReferenceMarket(funds: Fund[], active: boolean, priceOnly = false) {
  const client = useQueryClient()
  const history = useQueries({
    queries: funds.map((f) => historyQuery(f.code, true)),
    combine: dailyData,
  })
  const snapshot = useQuery({
    queryKey: ['snapshot'],
    queryFn: snapshots,
    enabled: active && !!funds.length,
    staleTime: Infinity,
  })
  const live = useQueries({
    queries: funds.map((f) => ({ ...sessionQuery(client, f.code), enabled: active })),
    combine: sessionData,
  })
  return useMemo(() => {
    const books: Books = {},
      dates = new Set<string>()
    funds.forEach((f, i) => {
      const archive = history[i] ?? {},
        { session, failed } = live[i]
      const stored = snapshot.data?.[f.code]
      const selected = newest(stored, session)
      const series = referenceSeries(
        archive,
        {},
        selected,
        selected === stored ? 'archiveLabel' : failed ? 'cachedLabel' : undefined,
        priceOnly,
      )
      books[f.code] = series
      for (const date of series.keys()) dates.add(date)
      if (selected) dates.add(selected.date)
    })
    return { books, dates: [...dates].sort().reverse() }
  }, [funds, history, live, snapshot.data, priceOnly])
}

// Keep the query arrays stable while an unrelated pane re-renders.
const collectBars = (results: { data?: Days | Sessions; isPending: boolean; isError: boolean }[]) =>
  results.map(({ data, isPending, isError }) => ({ data, isPending, isError }))

export function useBars(funds: Fund[], p: Pane, limit: number) {
  const client = useQueryClient()
  const daily = isDaily(p.period),
    line = p.period === 0 && !p.view
  const { formula, program, inputs, error, missing } = useMemo(() => {
    const formula = p.metric === 'formula' ? p.formula! : presetFormula(p.metric, p.code)
    try {
      const program = chartProgram(formula.expression)
      const inputs = program.codes
        .map((code) => funds.find((f) => f.code === code))
        .filter((f): f is Fund => !!f)
      const missing = program.codes.find((code) => !inputs.some((f) => f.code === code))
      if (missing) return { formula, program: null, inputs: [], error: 'formulaUnknown', missing }
      if (program.needsDaily && !daily) throw Error('formulaNav')
      return { formula, program, inputs, error: '' }
    } catch (e) {
      return {
        formula,
        program: null,
        inputs: [],
        error: e instanceof Error ? e.message : 'formulaSyntax',
      }
    }
  }, [p.metric, p.code, p.formula, funds, daily])
  const requested = useMemo(() => {
    const groups = inputs
      .filter((f) => program?.refs.get(f.code)?.has('peermedian'))
      .map((f) => f.benchmark)
    return groups.length
      ? [
          ...inputs,
          ...funds.filter(
            (f) => groups.includes(f.benchmark) && !inputs.some((input) => input.code === f.code),
          ),
        ]
      : inputs
  }, [inputs, program, funds])
  const book = useQueries({
    queries: line ? [] : requested.map((f) => historyQuery(f.code, daily)),
    combine: collectBars,
  })
  const snapshot = useQuery({
    queryKey: ['snapshot'],
    queryFn: snapshots,
    enabled: line && !p.cutoff && !!program,
    staleTime: Infinity,
  })
  const current = useQueries({
    queries: line ? inputs.map((f) => sessionQuery(client, f.code, p.cutoff)) : [],
    combine: sessionData,
  })
  return useMemo(() => {
    let bars: Bar[] = [],
      dates: string[] = [],
      sources: string[] = [],
      older = false,
      fallback = ''
    let pending = false,
      failed = false
    const result = () => ({
      bars,
      dates,
      sources,
      older,
      fallback,
      pending,
      failed,
      formula,
      error,
      missing,
      inputs,
    })
    if (!program) return result()
    const candle = p.metric === 'premium' || p.metric === 'nav' || p.metric === 'price'
    const project = (price: number, iopv: number | null, nav?: number | null) =>
      program.evaluate({ close: price, iopv, nav })
    const evaluate = (series: Bar[][]) => formulaSeries(series[0], program, ...series.slice(1))
    if (line) {
      const sessions = inputs.map((f, i) => {
        const stored = !p.cutoff ? snapshot.data?.[f.code] : undefined
        const session = newest(stored, current[i].session)
        if (!session) {
          if (current[i].failed) failed = true
          else pending = true
        } else if (session === stored) fallback = 'archiveLabel'
        else if (current[i].failed) fallback = 'cachedLabel'
        return session
      })
      const calendars = inputs.map(
        (f, i) =>
          new Set([
            ...f.minuteHistory.dates,
            ...f.rows.filter((r) => r.date > f.minuteHistory.dates.at(-1)!).map((r) => r.date),
            ...(sessions[i] ? [sessions[i]!.date] : []),
          ]),
      )
      dates = [...calendars[0]]
        .filter((d) => calendars.every((set) => set.has(d)))
        .sort()
        .reverse()
      if (failed || pending) return result()
      sources = sessions.map((s) => s!.source)
      bars = evaluate(
        sessions.map((session) =>
          session!.rows.map((r) => {
            const minute = Number(r.time.slice(0, 2)) * 60 + Number(r.time.slice(3))
            return {
              date: session!.date,
              time: marketStamp(session!.date, minute),
              minute,
              price: r.price,
              close: r.price,
              open: r.price,
              high: r.price,
              low: r.price,
              iopv: r.iopv,
              volume: session!.volumeUnit === '手' ? r.volume * 100 : r.volume,
              overlays: [],
              vma: [],
            }
          }),
        ),
      )
      return result()
    }
    pending = book.some((r) => r.isPending)
    failed = book.some((r) => r.isError)
    if (failed || pending) return result()
    const data = book.map((r) => r.data!)
    if (daily) {
      const books = data as Days[]
      const contexts = inputs.map((f, i) => {
        const keys = program.refs.get(f.code)!
        const rank = p.metric === 'premium' || keys.has('pct250')
        const group = keys.has('peermedian')
        if (!rank && !group) return null
        const peers = group
          ? books.filter((_, j) => i !== j && requested[j].benchmark === f.benchmark)
          : []
        return dailyContext(books[i], peers, rank)
      })
      const days = eligibleDays(
        inputs.map((f, i) => {
          const keys = program.refs.get(f.code)!
          const required = ['peermedian', 'pct250'] as const
          if (!required.some((k) => keys.has(k))) return books[i]
          return Object.fromEntries(
            Object.entries(books[i]).filter(([d]) =>
              required.every((k) => !keys.has(k) || contexts[i]?.get(d)?.[k] != null),
            ),
          )
        }),
        inputs.map((f) => f.map),
        program,
      )
      dates = Object.keys(days[0]).sort().reverse()
      sources = inputs.map(dayCandleUrl)
      const series = days.map((d, i) =>
        calendarBars(
          d,
          inputs[i].map,
          candle ? (p.metric as 'premium' | 'nav' | 'price') : 'price',
          p.period === 'month',
          p.cutoff,
          candle ? project : undefined,
        ),
      )
      series.forEach((rows, i) => {
        if (contexts[i]) for (const b of rows) Object.assign(b, contexts[i]?.get(b.date))
      })
      bars = candle ? series[0] : evaluate(series)
    } else {
      const sessions = data as Sessions[]
      dates = Object.keys(sessions[0])
        .filter((d) => sessions.every((s) => s[d]))
        .sort()
        .reverse()
      const end = p.cutoff || dates[0]
      sources = end ? inputs.map((f) => historicalMinuteUrl(f, end)) : []
      if (sessions[0][end]) {
        const batches: Bar[][] = []
        let count = 0
        for (const d of dates) {
          if (d > end) continue
          if (count >= limit && (!p.view || d < p.view.from.slice(0, 10))) {
            older = true
            break
          }
          const rows = commonMinutes(
            sessions.map((s) => s[d]),
            program,
          )
          const series = rows.map((r) =>
            aggregateSession(
              d,
              r,
              Number(p.period) || 1,
              p.metric !== 'premium',
              candle ? project : undefined,
            ),
          )
          const batch = candle ? series[0] : evaluate(series)
          if (candle && !batch.length && d === end) break
          count += batch.length
          batches.push(batch)
        }
        bars = batches.reverse().flat()
      }
    }
    return result()
  }, [
    inputs,
    requested,
    program,
    formula,
    error,
    missing,
    book,
    current,
    snapshot.data,
    p,
    limit,
    line,
    daily,
  ])
}
