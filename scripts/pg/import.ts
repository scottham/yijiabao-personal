import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import postgres from 'postgres'
import { decodeSessions } from '../../lib/market/codec'
import type { Dashboard, Days } from '../../lib/market/types'

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
function fixed(n: number, scale = 10000) {
  const v = Math.round(n * scale)
  if (!Number.isSafeInteger(v) || v / scale !== n) throw Error('Invalid decimal precision: ' + n)
  return v
}
async function main() {
  if (!process.env.PGHOST || !process.env.PGDATABASE?.startsWith('yjb'))
    throw Error('Set PGHOST and PGDATABASE=yjb... explicitly')
  const root = process.argv[2]
  if (!root) throw Error('Usage: npm run pg:import -- <directory>')
  const source = readFileSync(join(root, 'data.json'))
  const { funds, verifiedOn }: Dashboard = JSON.parse(source.toString())
  if (
    !funds?.length ||
    funds.some(
      (f) =>
        !f.rows?.length ||
        !f.minuteHistory?.dates?.length ||
        !f.name ||
        ![f.priceSource, f.archivePriceSource, f.navSource, f.fundUrl].every(
          (x) => typeof x === 'string',
        ) ||
        (f.demo === true) !== (process.env.PGDATABASE === 'yjb_demo'),
    )
  )
    throw Error('Expected matching dataset type and non-empty price, NAV and minute histories')
  const files = new Map<string, Buffer>([['data.json', source]])
  for (const f of funds) {
    if (!/^\d{6}$/.test(f.code)) throw Error('Unexpected code')
    const months = new Set(f.minuteHistory.dates.map((d) => d.slice(0, 7)))
    for (const month of [...months, 'days']) {
      if (!/^(days|\d{4}-\d{2})$/.test(month)) throw Error('Unexpected month')
      const name = 'archive/' + f.code + '-' + month + '.gz'
      files.set(name, readFileSync(join(root, name)))
    }
  }
  const hash = digest(Buffer.from(JSON.stringify([...files].map(([n, b]) => [n, digest(b)]))))
  const sql = postgres({ max: 1, onnotice: () => {} })
  try {
    await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(76004511)`
      await tx.unsafe(readFileSync('db/postgres/001_market.sql', 'utf8'))
      const [state] = await tx`select * from dataset_state for update`
      if (state.archive_hash === hash) {
        console.log('Unchanged archive, skipped')
        return
      }
      if (state.archive_hash || (await tx`select 1 from instruments limit 1`).length)
        throw Error('Refusing to replace a populated database. Use a fresh yjb database.')
      const batches = new Map<string, number>()
      for (const [name, bytes] of files) {
        const [source] =
          await tx`insert into source_batches(source,sha256) values(${name},${digest(bytes)}) returning id`
        batches.set(name, source.id)
      }
      for (const { rows, ...f } of funds) {
        const [instrument] =
          await tx`insert into instruments(code,profile) values(${f.code},${tx.json(f)}) returning id`
        const id = instrument.id
        const name = 'archive/' + f.code + '-days.gz'
        const days: Days = JSON.parse(gunzipSync(files.get(name)!).toString())
        const daily = Object.entries(days).map(([date, [o, h, l, c, v, i, a]]) => ({
          instrument_id: id,
          trade_date: date,
          open: fixed(o),
          high: fixed(h),
          low: fixed(l),
          close: fixed(c),
          volume: fixed(v, 1),
          iopv: i ? fixed(i) : null,
          amount: a == null ? null : fixed(a, 100),
          source_id: batches.get(name)!,
        }))
        await tx`insert into bars_1d ${tx(daily)}`
        await tx`insert into navs ${tx(
          rows.map((r) => {
            if (days[r.date]?.[3] !== r.close)
              throw Error('Mismatched NAV ' + f.code + ' ' + r.date)
            const evidence = f.navEvidence?.[r.date] || f.historyNavSource || f.fundUrl
            return {
              instrument_id: id,
              nav_date: r.date,
              nav: fixed(r.nav),
              matched_close: fixed(r.close),
              status: 'imported',
              evidence,
              source_id: batches.get('data.json')!,
            }
          }),
        )}`
        let count = 0
        const dates: string[] = []
        for (const month of new Set(f.minuteHistory.dates.map((d) => d.slice(0, 7)))) {
          const name = 'archive/' + f.code + '-' + month + '.gz'
          const sessions = decodeSessions(gunzipSync(files.get(name)!))
          const lines: string[] = []
          for (const [day, minutes] of Object.entries(sessions)) {
            dates.push(day)
            if (
              !/^\d{4}-\d\d-\d\d$/.test(day) ||
              !day.startsWith(month) ||
              minutes.reduce((n, r) => n + r[6], 0) !== days[day]?.[4]
            )
              throw Error('Invalid session ' + f.code + ' ' + day)
            for (const [m, o, h, l, c, i, v] of minutes) {
              lines.push(
                [
                  id,
                  day,
                  fixed(v, 1),
                  batches.get(name),
                  fixed(o),
                  fixed(h),
                  fixed(l),
                  fixed(c),
                  i == null ? '' : fixed(i),
                  m,
                ].join(','),
              )
            }
          }
          count += lines.length
          const stream =
            await tx`copy bars_1m(instrument_id,trade_date,volume,source_id,open,high,low,close,iopv,minute) from stdin with (format csv)`.writable()
          await new Promise<void>((resolve, reject) => {
            stream.on('error', reject)
            stream.on('finish', resolve)
            stream.end(lines.join('\n') + '\n')
          })
        }
        if (count !== f.minuteHistory.count || dates.join() !== f.minuteHistory.dates.join())
          throw Error('Minute coverage mismatch ' + f.code)
      }
      await tx`update dataset_state set data_version=1,archive_hash=${hash},verified_on=${verifiedOn},imported_at=now()`
    })
    console.table(
      await sql`select (select count(*) from instruments) as funds,(select count(*) from bars_1d) as days,
       (select count(*) from navs) as navs,(select count(*) from navs where status='pending_review') as pending,
       count(*) as minutes,sum(volume) as volume from bars_1m`,
    )
  } finally {
    await sql.end()
  }
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
