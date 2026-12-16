import { candleProjector, formulaDays, type Program } from './formula'
import type { Bar, Days, Metric, Minute, Valuation } from './types'
export const asClock = (m: number) =>
  String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
export const marketStamp = (d: string, m = 900) => Date.parse(d + 'T00:00:00+08:00') / 1000 + m * 60
export function aggregateSession(
  date: string,
  rows: Minute[],
  period: number,
  price: boolean,
  projectPrice = candleProjector(price ? 'price' : 'premium'),
): Bar[] {
  // The opening auction and first continuous minute share the first bucket.
  // Exchange labels all later prints by the minute end (including 10:30).
  const bars: (Bar & { valid: boolean })[] = [],
    base = marketStamp(date, 0)
  let previous = -1,
    b!: Bar & { valid: boolean }
  for (const [m, o, h, l, c, iopv, v] of rows) {
    if (m < 570 || m > 900 || (m > 690 && m < 780) || !(v > 0)) continue
    const offset = m - (m >= 780 ? 660 : 570)
    const first = m === 570 || m === 780
    const slot = period === 1 ? m : Math.floor((offset - (first ? 0 : 1)) / period)
    const project = (x: number) => projectPrice(x, iopv)
    const close = project(c)
    const valid = close !== null
    if (slot !== previous) {
      // In a traded bucket whose first minute has no print, the exchange
      // starts with the previous trade. Do not add a bar or any volume.
      const gap = period > 1 && b && offset > slot * period + 1
      const open = project(gap ? b.price : o) ?? 0
      if (b && period > 1) {
        const end = Math.min(240, (previous + 1) * period)
        b.minute = end + (end > 120 ? 660 : 570)
        b.time = base + b.minute * 60
      }
      b = {
        date,
        overlays: [],
        vma: [],
        time: 0,
        price: c,
        close: 0,
        open,
        high: open,
        low: open,
        volume: 0,
        valid: true,
      }
      bars.push(b)
      previous = slot
    }
    b.valid = b.valid && valid
    b.volume += v
    if (valid) {
      b.high = Math.max(b.high, project(h)!)
      b.low = Math.min(b.low, project(l)!)
      b.close = close
    }
    b.time = base + m * 60
    b.minute = m
    b.price = c
    b.iopv = iopv
  }
  // A missing denominator invalidates a premium candle, never the price series.
  return bars.filter((x) => x.valid)
}
export function computeStudies(
  bars: Pick<Bar, 'close' | 'volume' | 'amount' | 'overlays' | 'vma'>[],
  study: string,
  periods: number[],
  volume: boolean,
  measure: 'amount' | 'volume' = 'volume',
) {
  const spans = study === 'BOLL' ? [20] : study ? periods : []
  const ma = spans.map((n) => ({ n, sum: 0, ema: 0 }))
  const vol = [5, 10].map((n) => ({ n, sum: 0, missing: -1 }))
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i],
      x = b.close
    b.overlays = []
    b.vma = []
    if (study === 'BOLL') {
      const n = 20
      if (i < n - 1) {
        b.overlays = [null, null, null]
      } else {
        let sum = 0
        for (let j = i - n + 1; j <= i; j++) sum += bars[j].close
        const avg = sum / n
        let sq = 0
        for (let j = i - n + 1; j <= i; j++) {
          const d = bars[j].close - avg
          sq += d * d
        }
        const spread = 2 * Math.sqrt(sq / n)
        b.overlays = [avg, avg + spread, avg - spread]
      }
    } else
      for (const s of ma) {
        const { n } = s,
          old = i < n ? 0 : bars[i - n].close
        s.sum += x - old
        if (i < n - 1) {
          b.overlays.push(null)
          continue
        }
        // Recompute exact window sum periodically to prevent floating-point drift over long series.
        let avg
        if (study === 'MA' && i % 256 === 0) {
          let exact = 0
          for (let j = i - n + 1; j <= i; j++) exact += bars[j].close
          s.sum = exact
          avg = exact / n
        } else {
          avg = s.sum / n
        }
        s.ema = i === n - 1 ? avg : s.ema + ((x - s.ema) * 2) / (n + 1)
        b.overlays.push(study === 'EMA' ? s.ema : avg)
      }
    if (volume)
      for (const s of vol) {
        const { n } = s
        s.sum += (b[measure] || 0) - (i < n ? 0 : bars[i - n][measure] || 0)
        if (!((b[measure] ?? 0) > 0)) s.missing = i
        b.vma.push(i < n - 1 || s.missing > i - n ? null : s.sum / n)
      }
  }
}
export function fromDay(day: string, range: number) {
  if (!range) return ''
  const start = new Date(day + 'T12:00:00Z'),
    d = start.getUTCDate()
  start.setUTCDate(1)
  start.setUTCMonth(start.getUTCMonth() - range)
  const max = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  start.setUTCDate(Math.min(d, max))
  return start.toISOString().slice(0, 10)
}

// A day's reference must be applied before resampling. Month-end IOPV / NAV
// belongs to the last day only, never to the earlier highs, lows or open.
export function calendarBars(
  days: Days,
  navMap: Map<string, Valuation>,
  metric: Extract<Metric, 'price' | 'premium' | 'nav'>,
  monthly: boolean,
  through = '',
  projectPrice = candleProjector(metric),
) {
  const out: (Bar & { bucket: string })[] = []
  for (const date of Object.keys(days).sort()) {
    if (through && date > through) break
    const [o, h, l, c, volume, iopv, amount] = days[date]
    const paired = navMap.get(date),
      nav = paired?.close === c ? paired.nav : null
    const value = (x: number) => projectPrice(x, iopv, nav)
    const close = value(c)
    if (close === null) continue
    const bucket = monthly ? date.slice(0, 7) : date
    let b = out.at(-1)
    if (!b || b.bucket !== bucket) {
      b = {
        bucket,
        overlays: [],
        vma: [],
        time: 0,
        price: c,
        date,
        close: 0,
        firstDate: date,
        amount: 0,
        open: value(o)!,
        high: value(h)!,
        low: value(l)!,
        volume: 0,
      }
      out.push(b)
    }
    b.high = Math.max(b.high, value(h)!)
    b.low = Math.min(b.low, value(l)!)
    b.close = close
    b.amount = b.amount == null || amount == null ? null : b.amount + amount
    b.volume += volume
    b.date = date
    b.time = marketStamp(date)
    b.price = c
    b.iopv = iopv
    b.nav = nav
  }
  return out
}

// Intersect at the source frequency. Independently sampling each month or
// five-minute bucket can pair two different trading days or closing prints.
export function eligibleDays(books: Days[], nav: Map<string, Valuation>[], program: Program) {
  const matched = books.map((days, i) => formulaDays(days, nav[i], program, i))
  if (matched.length === 1) return matched
  const common = Object.keys(matched[0]).filter((date) => matched.every((days) => days[date]))
  return matched.map((days) => Object.fromEntries(common.map((date) => [date, days[date]])))
}
export function commonMinutes(rows: Minute[][], program: Program) {
  if (rows.length === 1) return rows
  const times = rows.map((list, i) => {
    const needsRef = program.refs.get(program.codes[i])?.has('iopv')
    return new Set(list.filter((r) => r[6] > 0 && (!needsRef || (r[5] ?? 0) > 0)).map((r) => r[0]))
  })
  const common = new Set([...times[0]].filter((minute) => times.every((set) => set.has(minute))))
  return rows.map((list) => list.filter((r) => common.has(r[0])))
}
