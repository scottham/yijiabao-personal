import { premiumValue } from './formula'
import { median } from './metrics'
import type { Bar, Days, Fund } from './types'

export function hasPeers(code: string, funds: Fund[]) {
  const benchmark = funds.find((f) => f.code === code)?.benchmark
  return !!benchmark && funds.some((f) => f.code !== code && f.benchmark === benchmark)
}

type Context = Pick<Bar, 'pct250' | 'peermedian' | 'rank' | 'aboveMin' | 'peerCount'>
function premium(day?: Days[string]) {
  return day ? premiumValue({ close: day[3], iopv: day[5] }) : null
}

// Build the rolling window before cropping the chart, aligning a second symbol or sampling months.
export function dailyContext(days: Days, others: Days[], percentile: boolean) {
  const history: number[] = []
  const results = new Map<string, Context>()
  for (const date of Object.keys(days).sort()) {
    const value = premium(days[date])
    if (value === null) continue
    const info: Context = {}
    if (percentile) {
      history.push(value)
      if (history.length > 250) history.shift()
      if (history.length === 250)
        info.pct250 = (history.filter((v) => v <= value).length * 100) / 250
    }
    if (others.length) {
      const peers = others
        .map((other) => premium(other[date]))
        .filter((v): v is number => v !== null)
      if (peers.length) {
        info.peermedian = median(peers)
        info.rank = 1 + peers.filter((v) => v < value).length
        info.aboveMin = value - Math.min(value, ...peers)
        info.peerCount = peers.length + 1
      }
    }
    results.set(date, info)
  }
  return results
}
