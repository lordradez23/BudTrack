export type Plan = { id: string; name: string; cents: number; day: number }

const isPlan = (p: Plan) =>
  !!p && typeof p.id === 'string' && p.id.length <= 64 && typeof p.name === 'string' && p.name.length <= 40 && Number.isSafeInteger(p.cents) && p.cents > 0 && Number.isInteger(p.day) && p.day >= 1 && p.day <= 31

/** Plans to remind about now: their day has come, and it is 9am or later where the device is. */
export function duePlans(plans: unknown, timeZone: string, now: Date): { month: string; due: Plan[] } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((p) => [p.type, p.value]),
  )
  const lastDay = new Date(Date.UTC(+parts.year, +parts.month, 0)).getUTCDate()
  const due = +parts.hour < 9 || !Array.isArray(plans) ? [] : plans.filter(isPlan).filter((p) => Math.min(p.day, lastDay) === +parts.day)
  return { month: `${parts.year}-${parts.month}`, due }
}
