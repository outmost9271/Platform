// Check the original digits before numeric conversion can hide extra decimal places.
export function validOpportunityAmount(raw: string) {
  return /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw.trim()) && Number(raw) <= 9_999_999_999.99
}
