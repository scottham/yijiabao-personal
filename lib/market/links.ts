import type { Fund, Profile } from './types'
export function dailyNavLink(f: Fund, d: string) {
  if (f.map.get(d)?.refreshed || d > f.verifiedThrough) return f.map.get(d)?.navUrl || f.fundUrl
  return f.navEvidence?.[d] || f.historyNavSource || f.fundUrl
}
export function dayCandleUrl(f: Fund) {
  return f.demo ? '' : f.priceSource
}
export function historicalMinuteUrl(f: Profile, date: string) {
  return f.demo ? '' : f.archivePriceSource.replace('{date}', date)
}
