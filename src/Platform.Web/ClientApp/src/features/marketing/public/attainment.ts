import { percent, rateText } from '../model/board'

/** Use the plan board's rounding and never report 100% while still below target. */
export function planAttainment(amount: number, goal: number | null) {
  return rateText(goal === null ? null : percent({ count: amount, goal }))
}
