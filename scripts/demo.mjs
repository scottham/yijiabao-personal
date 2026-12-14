import { mkdirSync, writeFileSync } from 'node:fs'

const root = '.yjb/demo'
mkdirSync(root, { recursive: true })
const write = (file, value) => writeFileSync(root + '/' + file + '.json', JSON.stringify(value))
const dates = []
for (let t = Date.UTC(2025, 11, 12); dates.length < 260; t -= 86400000) {
  const date = new Date(t)
  if (date.getUTCDay() % 6) dates.unshift(date.toISOString().slice(0, 10))
}
const verifiedOn = dates.at(-1)
const daily = {}
const funds = Array.from('ABCD', (letter, k) => {
  const code = String(900001 + k)
  const minutes = {}
  const days = (daily[code] = {})
  const rows = dates.map((date, d) => {
    const base = 1720 + k * 230 + d + 90 * Math.sin(d / 24 + k)
    const nav = Math.round(base * 10) / 10000
    const ref = Math.round((base + 9 * Math.sin(d / 9)) * 10) / 10000
    const mid = base + 50 * Math.cos(d / 12 + k) + 8 * Math.sin(d)
    const price = (i) => Math.round(mid + 10 * Math.sin(i / 31 + d) + 4 * Math.cos(i / 8 + k))
    const bars = Array.from({ length: 240 }, (_, i) => {
      const o = price(i),
        c = price(i + 1)
      return [
        571 + i + (i >= 120 ? 90 : 0),
        o / 1000,
        (Math.max(o, c) + 1) / 1000,
        (Math.min(o, c) - 1) / 1000,
        c / 1000,
        ref,
        (100 + ((i * 31 + d * 17 + k) % 171)) * 100,
      ]
    })
    if (d >= dates.length - 5) minutes[date] = bars
    const close = bars.at(-1)[4]
    const volume = bars.reduce((total, bar) => total + bar[6], 0)
    const amount = Math.round(bars.reduce((total, bar) => total + bar[6] * bar[4], 0) * 100) / 100
    days[date] = [
      bars[0][1],
      Math.max(...bars.map((b) => b[2])),
      Math.min(...bars.map((b) => b[3])),
      close,
      volume,
      ref,
      amount,
    ]
    return { date, close, nav }
  })
  write(code, minutes)
  return {
    code,
    name: '模拟 ETF ' + letter,
    shortName: '模拟 ' + letter,
    manager: 'Demo',
    demo: true,
    exchange: k % 2 ? '深交所' : '上交所',
    benchmark: k < 2 ? '模拟指数 A' : '模拟指数 B',
    listingDate: dates[0],
    verifiedThrough: verifiedOn,
    minuteHistory: { dates: Object.keys(minutes), count: 1200 },
    priceSource: '',
    archivePriceSource: '',
    fundUrl: '',
    navSource: '',
    rows,
  }
})
write('data', { verifiedOn, funds })
write('day-refs', daily)
