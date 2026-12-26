export const EXPENSE_CATEGORIES = [
  { id: 'home', name: 'Home & bills', share: 40, words: 'rent mortgage electric electricity water gas bill internet wifi phone insurance council utility utilities netflix spotify subscription apple google hulu disney dstv gotv prepaid nepa ikedc ekedc airtime mtn glo airtel 9mobile verizon comcast vodafone broadband loan' },
  { id: 'groceries', name: 'Groceries', share: 15, words: 'grocery groceries supermarket market aldi lidl tesco walmart costco kroger safeway sainsburys shoprite food spar waitrose asda morrisons carrefour kaufland rewe publix target ebeano justrite' },
  { id: 'eating', name: 'Eating out', share: 10, words: 'restaurant lunch dinner breakfast brunch coffee cafe starbucks takeaway takeout pizza burger mcdonalds kfc doordash deliveroo ubereats bar drinks chowdeck glovo dominos chipotle subway nandos eats' },
  { id: 'transport', name: 'Transport', share: 10, words: 'uber lyft bolt taxi bus train tram metro fuel petrol parking toll flight shell exxon chevron bp total airline ryanair indrive' },
  { id: 'shopping', name: 'Shopping', share: 8, words: 'amazon clothes shoes zara ikea shop shopping ebay gift electronics jumia konga aliexpress temu shein hm asos' },
  { id: 'fun', name: 'Fun', share: 7, words: 'cinema movie movies game games concert ticket tickets steam party holiday hobby book books' },
  { id: 'health', name: 'Health', share: 5, words: 'pharmacy doctor dentist gym medicine haircut hospital optician vitamins therapy clinic cvs walgreens boots medical' },
  { id: 'other', name: 'Everything else', share: 5, words: '' },
] as const

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['id']
/** `transfer` is money moved between your own accounts: neither earned nor spent. */
export type Category = ExpenseCategory | 'income' | 'transfer'

/** Amounts are integer hundredths; dates are local calendar days, YYYY-MM-DD. */
export type Tx = { id: string; category: Category; cents: number; note: string; date: string }
export type Budgets = Partial<Record<ExpenseCategory, number>>

export const MAX_CENTS = 99_999_999_999

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const monthOf = (day: string) => day.slice(0, 7)
export const parseDay = (day: string) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10))
export const shiftMonth = (month: string, by: number) =>
  monthOf(isoDay(new Date(+month.slice(0, 4), +month.slice(5, 7) - 1 + by, 1)))
export const daysInMonth = (month: string) => new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate()

const isDay = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && isoDay(parseDay(v)) === v
const isCents = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= MAX_CENTS

/** Accepts 1234.5, 1,234.50 and 12,50. Returns null for anything that is not a positive amount. */
export function parseAmount(text: string): number | null {
  const s = text.replace(/\s/g, '')
  const m =
    /^(\d*)(?:[.,](\d{1,2})?)?$/.exec(s) ?? /^(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2})?)?$/.exec(s) ?? /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2})?)?$/.exec(s)
  if (!m) return null
  const cents = Number(m[1].replace(/[.,]/g, '') || 0) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
  return isCents(cents) ? cents : null
}

export const sum = (txs: Tx[]) => txs.reduce((total, t) => total + t.cents, 0)
export const isExpense = (t: Tx): t is Tx & { category: ExpenseCategory } => t.category !== 'income' && t.category !== 'transfer'
export const isIncome = (t: Tx) => t.category === 'income'

export function spentByCategory(txs: Tx[]) {
  const out = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.id, 0])) as Record<ExpenseCategory, number>
  for (const t of txs) if (isExpense(t)) out[t.category] += t.cents
  return out
}

export const budgetTotal = (budgets: Budgets) => Object.values(budgets).reduce((a, b) => a + b, 0)

const DEFAULT_SPLIT = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c.id, c.share])) as Budgets

/** Shares a total across categories in proportion to `weights`; the biggest one absorbs the rounding. */
export function splitBudget(total: number, weights: Budgets = DEFAULT_SPLIT): Budgets {
  if (!budgetTotal(weights)) weights = DEFAULT_SPLIT
  const entries = Object.entries(weights) as [ExpenseCategory, number][]
  const whole = budgetTotal(weights)
  // Whole currency units read better than odd cents.
  const out: Budgets = Object.fromEntries(entries.map(([id, w]) => [id, Math.floor(((w / whole) * total) / 100) * 100]))
  const biggest = entries.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
  out[biggest]! += total - budgetTotal(out)
  return out
}

/** Expenses that appeared exactly once, same note and amount, in both previous months but not yet this month. */
export function expectedBills(txs: Tx[], month: string): Tx[] {
  const byKey = (m: string) =>
    Map.groupBy(txs.filter((t) => isExpense(t) && t.note.trim() && monthOf(t.date) === m), (t) => `${t.note.trim().toLowerCase()}|${t.cents}`)
  const now = byKey(month)
  const before = byKey(shiftMonth(month, -2))
  return [...byKey(shiftMonth(month, -1))].filter(([k, list]) => list.length === 1 && before.get(k)?.length === 1 && !now.has(k)).map(([, [t]]) => t)
}

export function monthSummary(txs: Tx[], budgets: Budgets, today: string) {
  const month = monthOf(today)
  const all = txs.filter((t) => monthOf(t.date) === month)
  const expenses = all.filter(isExpense)
  const day = +today.slice(8)
  const days = daysInMonth(month)
  const spent = sum(expenses)
  const budget = budgetTotal(budgets)
  const byCategory = spentByCategory(expenses)
  const bills = expectedBills(txs, month)
  const isHome = (t: Tx) => t.category === 'home'
  // Rent and bills are not daily money: set their whole budget aside, or their real cost if that is higher.
  const homeCost = Math.max(budgets.home ?? 0, byCategory.home + sum(bills.filter(isHome)))
  const daily = expenses.filter((t) => !isHome(t))
  const dailyToday = sum(daily.filter((t) => t.date === today))
  const free = budget - homeCost - sum(bills.filter((t) => !isHome(t))) - (sum(daily) - dailyToday)
  return {
    month, day, days, spent, budget, bills, byCategory,
    income: sum(all.filter(isIncome)),
    left: budget - spent,
    setAside: homeCost - byCategory.home,
    // Today's share is fixed at the start of the day, so spending now lowers today, not every later day.
    safeToday: Math.floor(free / (days - day + 1)) - dailyToday,
  }
}

/** Month-end estimate per category, or null in the first days when a pace means nothing. */
export function forecast(txs: Tx[], today: string): Record<ExpenseCategory, number> | null {
  const day = +today.slice(8)
  if (day < 5) return null
  const month = monthOf(today)
  const expenses = txs.filter((t) => monthOf(t.date) === month && isExpense(t))
  const soFar = spentByCategory(expenses.filter((t) => t.date <= today))
  const planned = spentByCategory(expenses.filter((t) => t.date > today))
  const last = spentByCategory(txs.filter((t) => monthOf(t.date) === shiftMonth(month, -1)))
  const out = { ...soFar }
  for (const c of EXPENSE_CATEGORIES) {
    out[c.id] =
      c.id === 'home' // Bills arrive in lumps, so last month predicts better than daily pace.
        ? Math.max(soFar.home + planned.home, last.home)
        : Math.max(soFar[c.id] + planned[c.id], Math.round((soFar[c.id] / day) * daysInMonth(month)))
  }
  return out
}

export type Insight = { tone: 'danger' | 'warn' | 'good'; category: ExpenseCategory; kind: 'over' | 'pace' | 'up' | 'down'; cents: number }

export function insights(txs: Tx[], budgets: Budgets, today: string): Insight[] {
  const month = monthOf(today)
  const now = spentByCategory(txs.filter((t) => monthOf(t.date) === month))
  const cut = `${shiftMonth(month, -1)}-${today.slice(8)}`
  const then = spentByCategory(txs.filter((t) => monthOf(t.date) === shiftMonth(month, -1) && t.date <= cut))
  const ahead = forecast(txs, today)
  const out: Insight[] = []
  for (const { id: category } of EXPENSE_CATEGORIES) {
    const cap = budgets[category] ?? 0
    const change = now[category] - then[category]
    if (cap && now[category] > cap) out.push({ tone: 'danger', kind: 'over', category, cents: now[category] - cap })
    else if (cap && ahead && ahead[category] > cap * 1.05) out.push({ tone: 'warn', kind: 'pace', category, cents: ahead[category] - cap })
    else if (category !== 'home' && then[category] && change > then[category] * 0.25) out.push({ tone: 'warn', kind: 'up', category, cents: change })
    else if (category !== 'home' && now[category] && then[category] && change < then[category] * -0.25) out.push({ tone: 'good', kind: 'down', category, cents: -change })
  }
  const rank = { danger: 0, warn: 1, good: 2 }
  return out.sort((a, b) => rank[a.tone] - rank[b.tone] || b.cents - a.cents)
}

const wordsOf = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Your own past choices win over the built-in word list. */
export function guessCategory(note: string, txs: Tx[]): ExpenseCategory | null {
  const words = wordsOf(note)
  if (!words.length) return null
  const full = words.join(' ')
  const past = txs.filter(isExpense).sort((a, b) => b.date.localeCompare(a.date))
  const match = past.find((t) => wordsOf(t.note).join(' ') === full) ?? past.find((t) => wordsOf(t.note)[0] === words[0])
  if (match) return match.category
  return EXPENSE_CATEGORIES.find((c) => words.some((w) => c.words.split(' ').includes(w)))?.id ?? null
}

/** Running total for each day of a month, up to `through`. */
export function cumulative(txs: Tx[], month: string, through = daysInMonth(month)): number[] {
  const daily = Array<number>(through).fill(0)
  for (const t of txs) {
    const d = +t.date.slice(8)
    if (isExpense(t) && monthOf(t.date) === month && d <= through) daily[d - 1] += t.cents
  }
  let total = 0
  return daily.map((c) => (total += c))
}

/** Money to move to an investment platform every month. Day 31 means the last day. */
export type Plan = { id: string; name: string; cents: number; day: number }
export const PLATFORMS = [
  { id: 'stanbic', name: 'Stanbic MMF' },
  { id: 'bamboo', name: 'Bamboo' },
  { id: 'treasury', name: 'Treasury Bill' },
  { id: 'northquest', name: 'Northquest' },
]
/** The reminder server applies the same rule: a transfer named after the platform means it was sent. */
export const planDone = (txs: Tx[], plan: Plan, month: string) => txs.some((t) => t.category === 'transfer' && t.note === plan.name && monthOf(t.date) === month)

export function readPlans(value: unknown): Plan[] {
  if (value === undefined) return [] // saved before plans existed
  const plans = value as Plan[]
  if (!Array.isArray(plans) || plans.length > 20 || new Set(plans.map((p) => p?.id)).size !== plans.length) throw new Error('This file has damaged investment plans')
  return plans.map((p) => {
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 64 || typeof p.name !== 'string' || p.name.length > 40 || !isCents(p.cents) || !Number.isInteger(p.day) || p.day < 1 || p.day > 31) throw new Error('This file has a damaged investment plan')
    return { id: p.id, name: p.name, cents: p.cents, day: p.day }
  })
}

/** For income without a fixed date: what was in hand before any entry dated `since` or later, and how many days money should last. */
export type Cash = { cents: number; since: string; days: number }

const cashFlow = (txs: Tx[], since: string, today: string) =>
  txs.reduce((total, t) => (t.date < since || t.date > today ? total : isIncome(t) ? total + t.cents : total - t.cents), 0)

/** Records what someone has right now, so that entries already added today are not counted twice. */
export const startCash = (txs: Tx[], have: number, days: number, today: string): Cash => ({ cents: have - cashFlow(txs, today, today), since: today, days })

export function cashSummary(txs: Tx[], plans: Plan[], cash: Cash, today: string) {
  const have = cash.cents + cashFlow(txs, cash.since, today)
  const end = isoDay(new Date(parseDay(today).setDate(+today.slice(8) + cash.days - 1)))
  const month = monthOf(today)
  const dueBy = (m: string, day: number) => `${m}-${pad(Math.min(day, daysInMonth(m)))}` <= end
  // Bills and investments that fall inside the stretch this money has to cover.
  const held = [month, shiftMonth(month, 1)].reduce(
    (total, m) =>
      total +
      sum(expectedBills(txs, m).filter((t) => dueBy(m, +t.date.slice(8)))) +
      plans.reduce((a, p) => a + (!planDone(txs, p, m) && dueBy(m, p.day) ? p.cents : 0), 0),
    0,
  )
  const spentToday = sum(txs.filter((t) => t.date === today && isExpense(t) && t.category !== 'home'))
  const free = have + spentToday - held
  // Always spread over the full stretch, so extra money never lowers the number and late money never empties it.
  return { have, held, free, safeToday: Math.floor(free / cash.days) - spentToday }
}

export function readCash(value: unknown): Cash | null {
  if (value === undefined || value === null) return null
  const { cents, since, days } = value as Cash
  if (!Number.isSafeInteger(cents) || !isDay(since) || !Number.isInteger(days) || days < 1 || days > 31) throw new Error('This file has a damaged balance')
  return { cents, since, days }
}

export type Data = { txs: Tx[]; budgets: Budgets; currency: string; plans: Plan[]; cash: Cash | null }

/** Checks stored or imported JSON. Throws instead of silently dropping someone's records. */
export function readData(value: unknown): Data {
  const v = value as Data
  if (!v || typeof v !== 'object' || !Array.isArray(v.txs) || !v.budgets || typeof v.budgets !== 'object') throw new Error('Not a BudTrack file')
  const ids = new Set<string>(EXPENSE_CATEGORIES.map((c) => c.id))
  const seen = new Set<string>()
  const txs = v.txs.map((t) => {
    if (!t || typeof t.id !== 'string' || !t.id || t.id.length > 64 || seen.has(t.id) || !isCents(t.cents) || !isDay(t.date) || typeof t.note !== 'string' || !(ids.has(t.category) || t.category === 'income' || t.category === 'transfer'))
      throw new Error('This file has a damaged entry')
    seen.add(t.id)
    return { id: t.id, category: t.category, cents: t.cents, note: t.note.slice(0, 200), date: t.date }
  })
  const budgets: Budgets = {}
  for (const [id, cents] of Object.entries(v.budgets)) {
    if (!ids.has(id) || !(cents === 0 || isCents(cents))) throw new Error('This file has a damaged budget')
    budgets[id as ExpenseCategory] = cents
  }
  if (typeof v.currency !== 'string' || !/^[A-Z]{3}$/.test(v.currency)) throw new Error('This file has no currency')
  return { txs, budgets, currency: v.currency, plans: readPlans(v.plans), cash: readCash(v.cash) }
}
