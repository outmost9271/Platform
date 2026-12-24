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

export const computeQuoteTotal = (lines: readonly Pick<QuoteLine, 'quantity' | 'unitPrice'>[]): number => {
  let totalCents = 0n
  for (const line of lines) {
    totalCents += computeQuoteLineCents(line.quantity, line.unitPrice)
  }
  return Number(totalCents) / 100
}

/** Allocate integer cents by largest remainder. Ties use original row order, including between groups. */
export function allocateTotal(target: number, weights: bigint[]) {
  const base = weights.reduce((sum, value) => sum + value, 0n)
  const cents = toScaledBigInt(target, 2)
  if (base === 0n) return cents === 0n ? weights.map(() => 0n) : null
  const amounts = weights.map(weight => weight * cents / base)
  const remainder = cents - amounts.reduce((sum, value) => sum + value, 0n)
  const ranked = weights.map((weight, index) => ({ index, fraction: weight * cents % base }))
    .sort((a, b) => Number(b.fraction - a.fraction) || a.index - b.index)
  for (let i = 0; i < Number(remainder); i++) amounts[ranked[i].index]++
  return amounts
}

/** Totals are authoritative. Unit prices are rounded for display, never multiplied back. */
export function allocatedUnitPrice(amountCents: bigint, quantity: number) {
  const milli = toScaledBigInt(quantity, 3)
  const cents = (amountCents * 1000n + milli / 2n) / milli
  return cents > 10_000_000_000n ? null : Number(cents) / 100
}

export function saleByMargin(cost: number, margin: number) {
  const divisor = 10000n - toScaledBigInt(margin, 2)
  const cents = (toScaledBigInt(cost, 2) * 10000n + divisor / 2n) / divisor
  return cents > 100_000_000_000_000n ? null : Number(cents) / 100
}

/** Prices are cents; percentages are basis points. Only round at the unit-price boundary. */
export function discountedPrice(listPrice: number, discountRate: number) {
  return Number((toScaledBigInt(listPrice, 2) * toScaledBigInt(discountRate, 2) + 5000n) / 10000n) / 100
}

/** Gross margin is measured against our discounted sale, not against the purchase price. */
export function originalPrice(costPrice: number, margin: number, discountRate: number) {
  const divisor = (10000n - toScaledBigInt(margin, 2)) * toScaledBigInt(discountRate, 2)
  if (divisor <= 0n) return null
  const cents = (toScaledBigInt(costPrice, 2) * 100000000n + divisor / 2n) / divisor
  return cents > 10000000000n ? null : Number(cents) / 100
}

/** Use saved tax-inclusive totals. Round the margin once to the nearest basis point, including losses. */
export function computeGrossProfit(quoteTotal: number, costTotal: number) {
  const revenue = toScaledBigInt(quoteTotal, 2)
  if (revenue <= 0n) return null
  const profit = revenue - toScaledBigInt(costTotal, 2)
  const magnitude = profit < 0n ? -profit : profit
  const basisPoints = (magnitude * 10_000n + revenue / 2n) / revenue
  const sign = profit < 0n && basisPoints > 0n ? '-' : ''
  return {
    amount: Number(profit) / 100,
    margin: `${sign}${basisPoints / 100n}.${String(basisPoints % 100n).padStart(2, '0')}%`,
  }
}
