import { type Budgets, EXPENSE_CATEGORIES, type ExpenseCategory, isExpense, isIncome, monthOf, shiftMonth, spentByCategory, sum, type Tx } from './budget'

const NEEDS: ExpenseCategory[] = ['home', 'groceries', 'transport', 'health']
const ids = EXPENSE_CATEGORIES.map((c) => c.id)
export type MonthTotals = { month: string; income: number; spent: number }
export type Regular = { note: string; monthly: number; months: number; category: ExpenseCategory }
export type Habit =
  | { kind: 'overspent'; months: number; of: number; cents: number }
  | { kind: 'saving'; rate: number; gap: number }
  | { kind: 'small'; count: number; under: number; cents: number }
  | { kind: 'creep'; category: ExpenseCategory; before: number; now: number }
  | { kind: 'fees'; count: number; cents: number }
  | { kind: 'payday'; share: number; fair: number }

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}
const mean = (v: number[]) => (v.length ? sum2(v) / v.length : 0)
const sum2 = (v: number[]) => v.reduce((a, b) => a + b, 0)

/** The last 12 finished months that have data. A month that is still running would drag every average down. */
export function fullMonths(txs: Tx[], today: string): string[] {
  if (!txs.length) return []
  const first = txs.reduce((a, t) => (t.date < a ? t.date : a), txs[0].date)
  const months: string[] = []
  for (let i = 12; i >= 1; i--) {
    const m = shiftMonth(monthOf(today), -i)
    if (m > monthOf(first) || (m === monthOf(first) && +first.slice(8) <= 7)) months.push(m)
  }
  return months
}

/** Same payee, about the same amount, about once a month, still going. */
export function regularPayments(txs: Tx[], months: string[]): Regular[] {
  const inRange = new Set(months)
  const recent = new Set(months.slice(-2))
  const byNote = Map.groupBy(txs.filter((t) => isExpense(t) && t.note && inRange.has(monthOf(t.date))), (t) => t.note.toLowerCase())
  const out: Regular[] = []
  for (const list of byNote.values()) {
    const seen = new Set(list.map((t) => monthOf(t.date)))
    const typical = median(list.map((t) => t.cents))
    const steady = list.filter((t) => Math.abs(t.cents - typical) <= typical * 0.15).length / list.length
    if (seen.size < 3 || list.length > seen.size * 1.25 || steady < 0.75 || ![...seen].some((m) => recent.has(m))) continue
    const latest = list.reduce((a, b) => (b.date > a.date ? b : a))
    out.push({ note: latest.note, monthly: typical, months: seen.size, category: latest.category as ExpenseCategory })
  }
  return out.sort((a, b) => b.monthly - a.monthly)
}

/** 1, 2 or 5 times a power of ten, so "purchases under 10" reads naturally in any currency. */
const roundLimit = (cents: number) => {
  const unit = 10 ** Math.floor(Math.log10(cents))
  return unit * (cents / unit >= 5 ? 5 : cents / unit >= 2 ? 2 : 1)
}

export function yearReview(txs: Tx[], today: string) {
  const months = fullMonths(txs, today)
  if (!months.length) return null
  const n = months.length
  const inRange = new Set(months)
  const all = txs.filter((t) => inRange.has(monthOf(t.date)))
  const expenses = all.filter(isExpense)
  const totals: MonthTotals[] = months.map((month) => {
    const own = all.filter((t) => monthOf(t.date) === month)
    return { month, income: sum(own.filter(isIncome)), spent: sum(own.filter(isExpense)) }
  })
  const income = sum2(totals.map((t) => t.income))
  const spent = sum2(totals.map((t) => t.spent))
  const byCategory = spentByCategory(expenses)
  const needs = sum2(NEEDS.map((c) => byCategory[c]))
  const monthly = Object.fromEntries(ids.map((id) => [id, months.map((m) => sum(expenses.filter((t) => t.category === id && monthOf(t.date) === m)))])) as Record<ExpenseCategory, number[]>

  const habits: Habit[] = []
  const short = totals.filter((t) => t.income > 0 && t.spent > t.income)
  if (short.length) habits.push({ kind: 'overspent', months: short.length, of: n, cents: sum2(short.map((t) => t.spent - t.income)) })
  const rate = income ? (income - spent) / income : 0
  if (income && rate < 0.2) habits.push({ kind: 'saving', rate, gap: Math.round((income * 0.2 - (income - spent)) / n) })

  const daily = expenses.filter((t) => t.category !== 'home')
  if (spent / n >= 10_000) {
    const under = roundLimit(spent / n / 100)
    const small = daily.filter((t) => t.cents < under)
    if (sum(small) > spent * 0.03) habits.push({ kind: 'small', count: small.length, under, cents: sum(small) })
  }
  if (n >= 6)
    for (const id of ids) {
      const now = mean(monthly[id].slice(-3))
      const before = mean(monthly[id].slice(0, -3))
      if (id !== 'home' && before > 0 && now > before * 1.25 && now - before > (spent / n) * 0.02) habits.push({ kind: 'creep', category: id, before: Math.round(before), now: Math.round(now) })
    }
  const fees = all.filter((t) => isExpense(t) && /\b(fees?|charges?|overdraft|sms alert|maintenance|stamp duty|vat|levy)\b/i.test(t.note))
  if (fees.length > 2) habits.push({ kind: 'fees', count: fees.length, cents: sum(fees) })

  // Spending in the five days from the month's biggest credit, against an even spread.
  const paydays = months.map((m) => all.filter((t) => isIncome(t) && monthOf(t.date) === m).sort((a, b) => b.cents - a.cents)[0]?.date).filter(Boolean)
  if (paydays.length >= 3 && daily.length > 30) {
    const near = daily.filter((t) => paydays.some((p) => { const d = (Date.parse(t.date) - Date.parse(p)) / 864e5; return d >= 0 && d < 5 }))
    const share = sum(near) / sum(daily)
    const fair = (paydays.length * 5) / (n * 30.4)
    if (share > fair * 1.6) habits.push({ kind: 'payday', share, fair })
  }

  const payees = [...Map.groupBy(expenses.filter((t) => t.note), (t) => t.note.toLowerCase()).values()]
    .map((l) => ({ note: l[0].note, category: l[0].category, count: l.length, cents: sum(l) }))
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 6)

  return {
    months: totals, income, spent, kept: income - spent, rate: income ? rate : null,
    split: income ? { needs: needs / income, wants: (spent - needs) / income, saved: rate } : null,
    byCategory, habits, regular: regularPayments(txs, months), payees, plan: suggestBudget(monthly, income / n),
  }
}

/** Typical month per category, with a tenth off the wants; wants shrink further, to half at most, to leave 20% of income. */
export function suggestBudget(monthly: Record<ExpenseCategory, number[]>, income: number): Budgets {
  const typical = Object.fromEntries(ids.map((id) => [id, NEEDS.includes(id) ? Math.max(median(monthly[id]), mean(monthly[id])) : Math.min(median(monthly[id]) || Infinity, mean(monthly[id]))])) as Record<ExpenseCategory, number>
  const needs = sum2(NEEDS.map((c) => typical[c]))
  const wants = sum2(ids.filter((c) => !NEEDS.includes(c)).map((c) => typical[c]))
  const room = income ? (income * 0.8 - needs) / (wants || 1) : 0.9
  const factor = Math.min(0.9, Math.max(0.5, room))
  return Object.fromEntries(ids.map((id) => [id, Math.ceil((typical[id] * (NEEDS.includes(id) ? 1 : factor)) / 100) * 100]))
}
