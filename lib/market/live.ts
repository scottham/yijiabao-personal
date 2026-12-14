import type { Session } from './types'
export function newest(a?: Session, b?: Session) {
  if (!a || !b) return a ?? b
  const stamp = (s: Session) => s.date + ' ' + s.rows.at(-1)!.time
  return stamp(b) >= stamp(a) ? b : a
}
