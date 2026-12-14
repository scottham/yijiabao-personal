const decimalFormats = new Map<number, Intl.NumberFormat>()
export function num(value: number, digits: number) {
  if (!decimalFormats.has(digits)) {
    let fmt
    try {
      fmt = new Intl.NumberFormat('en-US', {
        useGrouping: false,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        roundingMode: 'halfExpand',
      })
    } catch {
      fmt = new Intl.NumberFormat('en-US', {
        useGrouping: false,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    }
    decimalFormats.set(digits, fmt)
  }
  const normalized = Number(Number(value).toFixed(10))
  const formatted = decimalFormats.get(digits)!.format(normalized)
  return formatted === '-0' + (digits ? '.' + '0'.repeat(digits) : '')
    ? formatted.slice(1)
    : formatted
}
export function signedNum(v: number, digits = 2) {
  const text = num(v, digits)
  const zero = '0' + (digits ? '.' + '0'.repeat(digits) : '')
  if (text === zero || text === '-' + zero) return zero
  return text.startsWith('-') ? text : '+' + text
}
export function signDir(v: number, digits = 2) {
  const text = signedNum(v, digits)
  return text.startsWith('+') ? 1 : text.startsWith('-') ? -1 : 0
}
export const signed = (v: number) => signedNum(v, 2)
