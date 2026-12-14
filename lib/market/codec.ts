import type { Sessions, Minute } from './types'
// Each session has its own clock, IOPV and previous close. See scripts/pack-bars.py.
export function decodeSessions(bytes: Uint8Array) {
  let pos = 0
  const sessions: Sessions = {}
  function read() {
    let v = 0,
      m = 1,
      b
    do {
      if (pos >= bytes.length || m > 2 ** 28) throw Error('Invalid exchange archive')
      b = bytes[pos++]
      v += (b & 127) * m
      m *= 128
    } while (b >= 128)
    return v
  }
  function delta() {
    const n = read()
    return n & 1 ? -(n + 1) / 2 : n / 2
  }
  while (pos < bytes.length) {
    const d = String(read()),
      date = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6),
      len = read()
    if (len > 241 || !len || d.length !== 8) throw Error('Invalid session')
    if (len > Math.floor((bytes.length - pos) / 7)) throw Error('Truncated session')
    const rows = (sessions[date] = Array.from({ length: len }, () => Array(7) as Minute))
    let t = 0,
      n = 0,
      prev = 0
    for (const r of rows) r[0] = t += read()
    for (const r of rows) r[5] = (n += delta()) / 10000 || null
    for (const r of rows) r[1] = delta()
    for (const r of rows) {
      r[1] += prev
      r[4] = prev = r[1] + delta()
    }
    for (const r of rows) r[2] = (Math.max(r[1], r[4]) + read()) / 1000
    for (const r of rows) {
      r[3] = (Math.min(r[1], r[4]) - read()) / 1000
      r[1] /= 1000
      r[4] /= 1000
    }
    for (const r of rows) {
      const v = read()
      r[6] = v & 1 ? (v - 1) / 2 : v * 50
    }
  }
  return sessions
}
