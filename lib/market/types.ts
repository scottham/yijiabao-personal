export interface Valuation {
  date: string
  close: number
  nav: number
  navUrl?: string
  refreshed?: boolean
}
export interface Profile {
  demo?: boolean
  code: string
  name: string
  displayName?: string
  shortName?: string
  manager: string
  exchange: '上交所' | '深交所'
  benchmark: string
  listingDate: string
  verifiedThrough: string
  minuteHistory: { dates: string[]; count: number }
  priceSource: string
  archivePriceSource: string
  fundUrl: string
  navSource: string
  navProvider?: 'csrc_eid'
  navDisclosurePage?: string
  navPendingCount?: number
  legacyNavSource?: string
  navRecentSource?: string
  historyNavSource?: string
  historyNavRaw?: string
  navQueries?: string[]
  navHistoryMethod?: string
  navEvidence?: Record<string, string>
  excludedDates?: { date: string; reason: string; source: string }[]
}
export type RawFund = Profile & { rows: Valuation[] }
export type Fund = RawFund & { map: Map<string, Valuation> }
export interface Dashboard {
  verifiedOn: string
  funds: RawFund[]
}
export interface Session {
  code: string
  date: string
  source: string
  volumeUnit?: string
  rows: { time: string; price: number; iopv: number | null; volume: number }[]
}
export type Minute = [
  minute: number,
  open: number,
  high: number,
  low: number,
  close: number,
  iopv: number | null,
  volume: number,
]
export type Daily = [
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
  iopv: number,
  amount?: number | null,
]
export type Days = Record<string, Daily>
export type Sessions = Record<string, Minute[]>
export type Metric =
  | 'price'
  | 'premium'
  | 'nav'
  | 'iopv'
  | 'unitNav'
  | 'volume'
  | 'amount'
  | 'peerGap'
  | 'percentile'
  | 'open'
  | 'high'
  | 'low'
  | 'priceGap'
  | 'midpoint'
  | 'formula'
export type Period = 'day' | 'month' | number
export interface Bar {
  date: string
  firstDate?: string
  minute?: number
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  volumeUnit?: string
  amount?: number | null
  pct250?: number
  peermedian?: number
  rank?: number
  peerCount?: number
  aboveMin?: number
  iopv?: number | null
  nav?: number | null
  price: number
  overlays: (number | null)[]
  vma: (number | null)[]
}
