import { describe, expect, it } from 'vitest'
import { regularPayments, yearReview } from './analysis'
import { cleanNote, dateOrder, findColumns, groupRows, parseBankAmount, parseBankDate, parseCsv, readRows, withoutDuplicates } from './bank'
import { type Category, shiftMonth, type Tx } from './budget'

const read = (csv: string) => {
  const rows = parseCsv(csv)
  const { header, columns } = findColumns(rows)!
  return readRows(rows, header, columns, dateOrder(rows.slice(header + 1).map((r) => r[columns.date])) ?? 'dmy')
}

describe('bank files', () => {
  it('reads debit and credit columns below account details', () => {
    const { rows, skipped } = read('Account Name,ADA O\nPeriod,01/01/2026 - 31/12/2026\n\nTrans Date,Value Date,Narration,Debit,Credit,Balance\n25/03/2026,25/03/2026,"POS PURCHASE 0412 SHOPRITE, LEKKI","12,500.00",,"90,000.00"\n28/03/2026,28/03/2026,SALARY,,"450,000.00","540,000.00"\nClosing balance,,,,,"540,000.00"')
    expect(rows).toEqual([{ date: '2026-03-25', note: 'Shoprite Lekki', cents: 1250000, out: true }, { date: '2026-03-28', note: 'Salary', cents: 45000000, out: false }])
    expect(skipped).toBe(1)
  })
  it('reads signed amounts, US dates and semicolons', () => {
    expect(read('Date;Description;Amount\n12/25/2026;Target;-20,50\n01/02/2026;Pay;1.000,00').rows.map((r) => [r.date, r.cents, r.out])).toEqual([['2026-12-25', 2050, true], ['2026-01-02', 100000, false]])
  })
  it('reads a separate Dr/Cr column', () => {
    expect(read('Date,Details,Amount,Dr/Cr\n2026-01-02,A shop,10.00,DR\n2026-01-03,Pay,10.00,CR').rows.map((r) => r.out)).toEqual([true, false])
  })
  it('keeps quoted commas, quotes and line breaks', () => expect(parseCsv('a,"b, ""c""\nd"\n1,2')).toEqual([['a', 'b, "c"\nd'], ['1', '2']]))
  it('gives up on files without a table', () => expect(findColumns(parseCsv('hello,world\n1,2'))).toBeNull())
  it.each([['2026-02-30', null], ['3 Apr 2026', '2026-04-03'], ['Apr 3, 2026', '2026-04-03'], ['03-Apr-26', '2026-04-03'], ['03/04/2026 14:20', '2026-04-03'], ['20260403', '2026-04-03']])('date %s', (s, d) => expect(parseBankDate(s, 'dmy')).toBe(d))
  it.each([['(45.00)', -4500], ['₦1,200.00', 120000], ['1.234,56', 123456], ['1,234', 123400], ['-0.5', -50], ['--', null], [12.345, 1235], ['Rs. 500', 50000], ['1,234,567', 123456700], ['20.00 DR', -2000]])('amount %s', (s, c) => expect(parseBankAmount(s)).toBe(c))
  it('gives repeat visits one name', () => expect(cleanNote('POS PURCHASE 0412 TESCO STORES 3321')).toBe(cleanNote('Card payment to TESCO STORES 9911 REF:88AB1')))
  it('groups merchants and sets own transfers and refunds apart', () => {
    const row = (note: string, out = true) => ({ date: '2026-01-01', note, cents: 100, out })
    const by = Object.fromEntries(groupRows([row('Netflix'), row('Netflix'), row('Savings Pot'), row('Amazon Refund', false), row('Acme Ltd', false), row('Zzz')], []).map((g) => [g.note, [g.category, g.count]]))
    expect(by).toEqual({ Zzz: ['other', 1], Netflix: ['home', 2], 'Savings Pot': ['transfer', 1], 'Amazon Refund': ['transfer', 1], 'Acme Ltd': ['income', 1] })
  })
  it('remembers earlier choices', () => {
    const past: Tx = { id: '1', date: '2026-01-01', cents: 5, note: 'Bola A', category: 'transfer' }
    expect(groupRows([{ date: '2026-02-01', note: 'Bola A', cents: 9, out: true }], [past])[0].category).toBe('transfer')
  })
  it('skips one saved entry per match, not all of them', () => {
    const row = { date: '2026-01-01', note: 'Coffee', cents: 300, out: true }
    expect(withoutDuplicates([row, row], [{ id: '1', date: '2026-01-01', cents: 300, note: 'x', category: 'eating' }])).toHaveLength(1)
  })
})

describe('year review', () => {
  let n = 0
  const tx = (date: string, cents: number, category: Category, note = ''): Tx => ({ id: String(n++), date, cents, category, note })
  const months = Array.from({ length: 12 }, (_, i) => shiftMonth('2026-12', i - 12))
  const year = months.flatMap((m, i) => [
    tx(`${m}-01`, 300000, 'income', 'Salary'), tx(`${m}-02`, 120000, 'home', 'Rent'), tx(`${m}-05`, 1599, 'home', 'Netflix'),
    tx(`${m}-10`, i > 8 ? 45000 : 20000, 'eating', 'Dinner'), tx(`${m}-20`, i > 8 ? 45000 : 20000, 'eating', 'Dinner'), tx(`${m}-21`, 50000, 'transfer', 'Savings'),
    ...[3, 9, 15, 27].map((d) => tx(`${m}-${String(d).padStart(2, '0')}`, 900, 'eating', 'Snack')),
  ])
  const r = yearReview([...year, tx('2026-12-03', 9999999, 'shopping')], '2026-12-25')!
  it('covers finished months only and leaves transfers out', () => {
    expect(r.months).toHaveLength(12)
    expect(r.income).toBe(3600000)
    expect(r.spent).toBe(12 * (120000 + 1599 + 3600) + 9 * 40000 + 3 * 90000)
  })
  it('adds up to all of the income', () => expect(r.split!.needs + r.split!.wants + r.split!.saved).toBeCloseTo(1))
  it('finds regular payments but not habits', () => expect(r.regular.map((x) => x.note)).toEqual(['Rent', 'Netflix']))
  it('notices a category creeping up', () => expect(r.habits.find((h) => h.kind === 'creep')).toMatchObject({ category: 'eating', before: 43600, now: 93600 }))
  it('ignores a subscription that already stopped', () => expect(regularPayments(months.slice(0, 6).map((m) => tx(`${m}-05`, 900, 'fun', 'Old')), months)).toEqual([]))
  it('plans needs in full and trims wants', () => {
    expect(r.plan.home).toBe(121600)
    expect(r.plan.eating).toBeLessThan(43600)
  })
  it('waits for one finished month', () => expect(yearReview([tx('2026-12-02', 5, 'fun')], '2026-12-25')).toBeNull())
})
