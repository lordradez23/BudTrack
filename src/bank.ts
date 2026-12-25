import { type Category, guessCategory, isExpense, isoDay, MAX_CENTS, parseDay, type Tx } from './budget'

export type Cell = string | number | boolean | Date | null
export type Columns = { date: number; note: number; amount: number; debit: number; credit: number; type: number }
export type DateOrder = 'dmy' | 'mdy'
export type BankRow = { date: string; note: string; cents: number; out: boolean }

/** Splits CSV text, working out whether commas, semicolons or tabs separate the columns. */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '')
  const sample = body.split(/\r?\n/, 40).join('\n')
  const count = (d: string) => sample.split(d).length
  const delimiter = [',', ';', '\t', '|'].reduce((a, b) => (count(b) > count(a) ? b : a))
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (body[i + 1] === '"') cell += body[++i]
      else quoted = false
    } else if (c === '"' && !cell.trim()) {
      quoted = true
      cell = ''
    } else if (c === delimiter) {
      row.push(cell)
      cell = ''
    } else if (c === '\n') {
      rows.push([...row, cell])
      row = []
      cell = ''
    } else if (c !== '\r') cell += c
  }
  if (cell || row.length) rows.push([...row, cell])
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean))
}

const HEADERS: [keyof Columns, RegExp][] = [
  ['date', /\bdate\b|^posted|^time/],
  ['debit', /debit|withdraw|money out|paid out|\bspent\b|outflow/],
  ['credit', /credit|deposit|lodg|money in\b|paid in\b|inflow/],
  ['type', /^(type|dr ?\/? ?cr|cr ?\/? ?dr|transaction type|direction)$/],
  ['amount', /amount|^value\b(?!.*date)/],
  ['note', /descri|narrat|detail|remark|memo|payee|merchant|counterparty|particular|\bname\b|beneficiary/],
]

/** Banks often print account details above the table, so look for the first row that reads like a header. */
export function findColumns(rows: Cell[][]): { header: number; columns: Columns } | null {
  for (let header = 0; header < Math.min(rows.length, 60); header++) {
    const columns: Columns = { date: -1, note: -1, amount: -1, debit: -1, credit: -1, type: -1 }
    rows[header].forEach((cell, i) => {
      const name = String(cell ?? '').toLowerCase().replace(/[^a-z/ ]+/g, ' ').replace(/\s+/g, ' ').trim()
      if (!name || name.length > 40 || /balance/.test(name)) return
      const key = HEADERS.find(([, re]) => re.test(name))?.[0]
      // "Value date" sits beside the real transaction date; keep whichever comes first.
      if (key && columns[key] < 0) columns[key] = i
    })
    if (columns.date >= 0 && (columns.amount >= 0 || columns.debit >= 0 || columns.credit >= 0)) return { header, columns }
  }
  return null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
export function parseBankDate(cell: Cell, order: DateOrder): string | null {
  // Spreadsheet dates arrive as UTC midnight.
  if (cell instanceof Date) return isNaN(+cell) ? null : cell.toISOString().slice(0, 10)
  const s = String(cell ?? '').trim().toLowerCase()
  let y: number, m: number, d: number
  let hit: RegExpExecArray | null
  if ((hit = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(s)) || (hit = /^(\d{4})(\d\d)(\d\d)$/.exec(s))) [y, m, d] = [+hit[1], +hit[2], +hit[3]]
  else if ((hit = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d\d)(?!\d)/.exec(s))) [d, m, y] = order === 'dmy' ? [+hit[1], +hit[2], +hit[3]] : [+hit[2], +hit[1], +hit[3]]
  else if ((hit = /^(?:[a-z]{3,9},? )?(\d{1,2})[-/. ]*([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d\d)(?!\d)/.exec(s))) [d, m, y] = [+hit[1], MONTHS.indexOf(hit[2]) + 1, +hit[3]]
  else if ((hit = /^(?:[a-z]{3,9},? )?([a-z]{3})[a-z]*[-/. ]*(\d{1,2})[-/., ]+(\d{4}|\d\d)(?!\d)/.exec(s))) [m, d, y] = [MONTHS.indexOf(hit[1]) + 1, +hit[2], +hit[3]]
  else return null
  if (y < 100) y += 2000
  const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return y > 1990 && m >= 1 && isoDay(parseDay(day)) === day ? day : null
}

/** 03/04/2026 is ambiguous on its own, but one 25/12 anywhere in the column settles it. */
export function dateOrder(cells: Cell[]): DateOrder | null {
  for (const c of cells) {
    const hit = /^(\d{1,2})[-/. ](\d{1,2})[-/. ]\d{2,4}/.exec(String(c instanceof Date ? '' : (c ?? '')).trim())
    if (hit && +hit[1] > 12) return 'dmy'
    if (hit && +hit[2] > 12) return 'mdy'
  }
  return null
}

/** Signed hundredths; null when the cell holds no amount. */
export function parseBankAmount(cell: Cell): number | null {
  if (typeof cell === 'number') return Number.isFinite(cell) ? Math.round(cell * 100) : null
  let s = String(cell ?? '').trim()
  if (!/\d/.test(s)) return null
  const negative = /^\(.*\)$|[-\u2212]|\bdr\b/i.test(s)
  s = s.replace(/[^\d.,]/g, '').replace(/^[.,]+(?=\d{3})|[.,]+$/g, '')
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  const decimals = last >= 0 ? s.length - last - 1 : 0
  // One separator followed by three digits groups thousands; anything else marks the decimals.
  const mixed = s.includes('.') && s.includes(',')
  const hasDecimals = last >= 0 && (mixed || (decimals !== 3 && s.split(s[last]).length === 2))
  const value = hasDecimals ? Number(`${s.slice(0, last).replace(/[.,]/g, '')}.${s.slice(last + 1)}`) : Number(s.replace(/[.,]/g, ''))
  return Number.isFinite(value) ? Math.round(value * 100) * (negative ? -1 : 1) : null
}

const NOISE = /\b(pos|web|atm|ussd|nip|neft|rtgs|ach|sepa|card|visa|mastercard|debit|credit|purchase|payment|pmt|pymt|transaction|txn|trf|ref|reference|id|no|on|at|via|to|from|by|the|contactless|recurring|online|mobile|app|local|intl|direct|value|date|com)\b/g

/** "POS PURCHASE 0412 TESCO STORES 3321 LONDON" and next week's version should both read "Tesco Stores London". */
export function cleanNote(raw: string): string {
  const base = raw.toLowerCase().replace(/https?:\/\/|www\./g, ' ').replace(/[^\p{L}\p{N}&' ]+/gu, ' ')
  const plain = base.replace(/\S*\d\S*/g, ' ').replace(/\s+/g, ' ').trim()
  const short = plain.replace(NOISE, ' ').replace(/\s+/g, ' ').trim()
  const words = (short.length > 2 ? short : plain || raw.trim().toLowerCase()).split(' ').slice(0, 5).join(' ')
  return words.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()).slice(0, 80)
}

export function readRows(rows: Cell[][], header: number, c: Columns, order: DateOrder, swapped = false): { rows: BankRow[]; skipped: number } {
  const out: BankRow[] = []
  let skipped = 0
  const cell = (r: Cell[], i: number) => (i >= 0 ? (r[i] ?? null) : null)
  for (const r of rows.slice(header + 1)) {
    const date = parseBankDate(cell(r, c.date), order)
    const debit = Math.abs(parseBankAmount(cell(r, c.debit)) ?? 0)
    const credit = Math.abs(parseBankAmount(cell(r, c.credit)) ?? 0)
    let signed = credit - debit
    if (!debit && !credit) {
      signed = parseBankAmount(cell(r, c.amount)) ?? 0
      const type = String(cell(r, c.type) ?? '').toLowerCase()
      if (/\b(dr?|debit|out|withdrawal|expense|purchase)\b/.test(type)) signed = -Math.abs(signed)
      else if (/\b(cr?|credit|in|deposit|income)\b/.test(type)) signed = Math.abs(signed)
    }
    if (swapped) signed = -signed
    if (!date || !signed || Math.abs(signed) > MAX_CENTS) {
      skipped++
      continue
    }
    out.push({ date, note: cleanNote(String(cell(r, c.note) ?? '')) || (signed < 0 ? 'Bank payment' : 'Bank credit'), cents: Math.abs(signed), out: signed < 0 })
  }
  return { rows: out, skipped }
}

const OWN = /\b(savings?|own account|piggyvest|cowrywise|round ?up|vanguard|robinhood|coinbase|credit card payment|card repayment)\b/i
const RETURNED = /\b(refund|reversal|reversed|rvsl|returned|chargeback)\b/i

export function suggestCategory(row: BankRow, past: Tx[]): Category {
  const before = past.find((t) => t.note === row.note && (row.out ? t.category !== 'income' : !isExpense(t)))
  if (before) return before.category
  if (OWN.test(row.note) || (!row.out && RETURNED.test(row.note))) return 'transfer'
  return row.out ? (guessCategory(row.note, past) ?? 'other') : 'income'
}

/** Drops rows that match something already saved on the same day for the same amount, one for one. */
export function withoutDuplicates(rows: BankRow[], txs: Tx[]): BankRow[] {
  const key = (date: string, cents: number) => `${date}|${cents}`
  const have = new Map<string, number>()
  for (const t of txs) have.set(key(t.date, t.cents), (have.get(key(t.date, t.cents)) ?? 0) + 1)
  return rows.filter((r) => {
    const k = key(r.date, r.cents)
    const left = have.get(k) ?? 0
    if (left) have.set(k, left - 1)
    return !left
  })
}

export type Group = { key: string; note: string; out: boolean; count: number; cents: number; category: Category }
export const groupKey = (r: BankRow) => `${r.out ? '-' : '+'}${r.note}`

/** One line per merchant, unsure ones first, so a year can be reviewed in a minute. */
export function groupRows(rows: BankRow[], past: Tx[]): Group[] {
  // Newest choice per payee, which also keeps the lookups short.
  const known = [...new Map([...past].sort((a, b) => a.date.localeCompare(b.date)).map((t) => [`${isExpense(t)}${t.note}`, t])).values()].reverse()
  const groups = new Map<string, Group>()
  for (const r of rows) {
    const key = groupKey(r)
    const g = groups.get(key)
    if (g) {
      g.count++
      g.cents += r.cents
    } else groups.set(key, { key, note: r.note, out: r.out, count: 1, cents: r.cents, category: suggestCategory(r, known) })
  }
  const unsure = (g: Group) => (g.category === 'other' ? 0 : 1)
  return [...groups.values()].sort((a, b) => unsure(a) - unsure(b) || b.cents - a.cents)
}
