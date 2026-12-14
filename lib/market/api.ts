import { historicalMinuteUrl } from './links'
import type { Dashboard, Fund, Session, Valuation, Days, Sessions } from './types'
let snapshot:
  { version: number; funds: Map<string, Fund>; live?: Promise<Record<string, Session>> } | undefined

async function pgData<T>(path: string): Promise<T> {
  if (!snapshot) throw Error('Catalog is not ready')
  const url = 'api/v1/' + path + (path.includes('?') ? '&' : '?') + 'version=' + snapshot.version
  const result = await json<{ version: number; data: T }>(url)
  if (result.version !== snapshot.version) throw Error('Market version changed')
  return result.data
}
function pgLive() {
  if (!snapshot) throw Error('Catalog is not ready')
  const current = snapshot
  return (current.live ??= pgData<Record<string, Session>>('live')
    .then((rows) => {
      for (const row of Object.values(rows))
        row.source = historicalMinuteUrl(current.funds.get(row.code)!, row.date)
      return rows
    })
    .catch((error) => {
      current.live = undefined
      throw error
    }))
}
async function pgSession(code: string, date: string): Promise<Session> {
  if (!date) return (await pgLive())[code]
  if (!validDate(date)) throw Error('Invalid date')
  const series = await pgData<Record<string, Sessions>>(
    'series?interval=1m&codes=' + code + '&from=' + date + '&to=' + date,
  )
  return {
    code,
    date,
    source: historicalMinuteUrl(snapshot!.funds.get(code)!, date),
    rows: (series[code][date] ?? []).map(([m, open, high, low, price, iopv, volume]) => ({
      time: String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'),
      price,
      iopv,
      volume,
      open,
      high,
      low,
    })),
  }
}

export const today = () => new Date(Date.now() + 28800000).toISOString().slice(0, 10)
function validDate(d: string, checkFuture = true) {
  return (
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    (!checkFuture || d <= today()) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().slice(0, 10) === d
  )
}
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const valid = (r: Valuation) => r && validDate(r.date) && positive(r.close) && positive(r.nav)
async function response(path: string, ms = 16000) {
  const signal = AbortSignal.timeout(ms)
  const r = await fetch('/' + path, { signal, cache: 'no-store' })
  if (!r.ok) throw Error(path + ' HTTP ' + r.status)
  return r
}
async function json<T>(path: string): Promise<T> {
  return (await response(path)).json()
}
function index(data: Dashboard) {
  const funds: Fund[] = data.funds.map((f) => ({
    ...f,
    map: new Map(f.rows.map((row) => [row.date, row])),
  }))
  const dates = [...new Set(funds.flatMap((f) => f.rows.map((row) => row.date)))].sort().reverse()
  return { funds, dates, verifiedOn: data.verifiedOn }
}
export async function dashboard() {
  const data = await json<Dashboard & { version?: number }>('api/v1/catalog')
  if (
    !Array.isArray(data.funds) ||
    !data.funds.length ||
    !data.funds.every(
      (f) =>
        /^\d{6}$/.test(f.code) &&
        f.rows.length &&
        f.rows.every((r) => validDate(r.date, false) && positive(r.close) && positive(r.nav)),
    )
  )
    throw Error('Invalid fund archive')
  if (!data.version || (snapshot && snapshot.version !== data.version))
    throw Error('Reload to read the new archive')
  const market = index(data)
  snapshot ??= { version: data.version, funds: new Map(market.funds.map((f) => [f.code, f])) }
  return market
}
export type Market = ReturnType<typeof index>
export async function archive(code: string, days: boolean) {
  const rows = await pgData<Record<string, Days | Sessions>>(
    'series?codes=' + code + '&interval=' + (days ? '1d' : '1m'),
  )
  if (!Object.keys(rows[code]).length) throw Error('Empty archive')
  return rows[code]
}
export const snapshots = pgLive
export async function intraday(code: string, date: string) {
  const d = await pgSession(code, date)
  if (
    d.code !== code ||
    !validDate(d.date) ||
    (date && date !== d.date) ||
    !d.rows?.length ||
    !d.rows.every(
      (r, i) =>
        /^\d\d:\d\d$/.test(r.time) &&
        positive(r.price) &&
        (r.iopv === null || positive(r.iopv)) &&
        (!i || d.rows[i - 1].time < r.time),
    )
  )
    throw Error('Invalid quote')
  return d
}
