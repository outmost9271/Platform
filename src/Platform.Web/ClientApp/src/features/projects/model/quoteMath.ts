import type { QuoteLine } from '../api/projectApi'

/** Converts a finite decimal number to an exact scaled BigInt without float rounding drift. */
function toScaledBigInt(value: number, decimals: number): bigint {
  if (!Number.isFinite(value)) return 0n
  const fixed = value.toFixed(decimals)
  const negative = fixed.startsWith('-')
  const unsigned = negative ? fixed.slice(1) : fixed
  const [whole, frac = ''] = unsigned.split('.')
  const digits = whole + frac.padEnd(decimals, '0').slice(0, decimals)
  const result = BigInt(digits)
  return negative ? -result : result
}

/** Matches backend decimal.Round(qty * unitPrice, 2, MidpointRounding.AwayFromZero) in exact integer cents. */
export function computeQuoteLineCents(quantity: number, unitPrice: number): bigint {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0n
  const qtyMilli = toScaledBigInt(quantity, 3)
  const priceCents = toScaledBigInt(unitPrice, 2)
  const raw = qtyMilli * priceCents
  const absRaw = raw < 0n ? -raw : raw
  const cents = (absRaw + 500n) / 1000n
  return raw < 0n ? -cents : cents
}

export const computeQuoteLineAmount = (quantity: number, unitPrice: number): number =>
  Number(computeQuoteLineCents(quantity, unitPrice)) / 100

export const computeQuoteTotal = (lines: readonly QuoteLine[]): number => {
  let totalCents = 0n
  for (const line of lines) {
    totalCents += computeQuoteLineCents(line.quantity, line.unitPrice)
  }
  return Number(totalCents) / 100
}

export const hasAtMostDecimals = (value: number, maxDecimals: number): boolean => {
  if (!Number.isFinite(value)) return false
  const factor = 10 ** maxDecimals
  return Math.abs(Math.round(value * factor) - value * factor) < 1e-6
}
