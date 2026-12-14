import { asClock } from '../market/study'
import type { Bar, Period } from '../market/types'

// Inclusive exchange-local labels. Never parse a date input in the browser's time zone.
export interface TimeWindow {
  from: string
  to: string
}
export function barWindow(first: Bar, last: Bar): TimeWindow {
  const stamp = (b: Bar) => b.date + (b.minute === undefined ? '' : 'T' + asClock(b.minute))
  return { from: first.firstDate ?? stamp(first), to: stamp(last) }
}
export function windowLabel({ from, to }: TimeWindow) {
  return (
    from.replace('T', ' ') +
    ' — ' +
    (from.length > 10 && from.slice(0, 10) === to.slice(0, 10)
      ? to.slice(11)
      : to.replace('T', ' '))
  )
}
export function adaptWindow(w: TimeWindow, period: Period): TimeWindow {
  if (typeof period !== 'number') return { from: w.from.slice(0, 10), to: w.to.slice(0, 10) }
  return {
    from: w.from.length === 10 ? w.from + 'T09:30' : w.from,
    to: w.to.length === 10 ? w.to + 'T15:00' : w.to,
  }
}
// A month intersects the requested dates even when its last trade falls after the end.
export function windowBounds(bars: Bar[], w: TimeWindow) {
  function lowerBound(matches: (b: Bar) => boolean) {
    let lo = 0,
      hi = bars.length
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (matches(bars[mid])) hi = mid
      else lo = mid + 1
    }
    return lo
  }
  const from = lowerBound((b) => barWindow(b, b).to >= w.from)
  const to = lowerBound((b) => barWindow(b, b).from > w.to) - 1
  return to < from ? null : { from, to }
}
