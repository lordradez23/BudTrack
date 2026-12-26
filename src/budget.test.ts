import { describe, expect, it } from 'vitest'
import { type Category, budgetTotal, cashSummary, cumulative, daysInMonth, expectedBills, forecast, guessCategory, insights, monthSummary, parseAmount, readData, shiftMonth, splitBudget, startCash, type Tx } from './budget'

let n = 0
const tx = (date: string, cents: number, category: Category = 'groceries', note = ''): Tx => ({ id: String(n++), date, cents, category, note })

describe('amounts', () => {
  it.each([['12', 1200], ['12.5', 1250], ['12,50', 1250], ['1,234.50', 123450], ['1.234,50', 123450], ['1,234', 123400], ['.99', 99], ['5.', 500]])('reads %s', (s, c) => expect(parseAmount(s)).toBe(c))
  it.each(['', '0', '-5', 'abc', '1.2.3', '12.345.6', '9999999999999'])('rejects "%s"', (s) => expect(parseAmount(s)).toBeNull())
  it('splits a budget without losing a cent', () => {
    for (const total of [100, 123457, 200000]) expect(budgetTotal(splitBudget(total))).toBe(total)
    expect(splitBudget(20000, { fun: 2500, home: 7500 })).toEqual({ fun: 5000, home: 15000 })
    expect(budgetTotal(splitBudget(5000, { fun: 0 }))).toBe(5000)
  })
})

describe('months', () => {
  it('crosses years and leap days', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(daysInMonth('2028-02')).toBe(29)
  })
})

describe('safe to spend', () => {
  const budgets = { groceries: 31000 }
  it('shares what is left over the remaining days, today included', () => {
    expect(monthSummary([], budgets, '2026-12-01').safeToday).toBe(1000)
    expect(monthSummary([tx('2026-12-01', 29000)], budgets, '2026-12-30').safeToday).toBe(1000)
  })
  it('takes today\'s spending off today only', () => {
    expect(monthSummary([tx('2026-12-01', 400)], budgets, '2026-12-01').safeToday).toBe(600)
  })
  it('works on the last day and when overspent', () => {
    expect(monthSummary([tx('2026-12-02', 32000)], budgets, '2026-12-31').safeToday).toBe(-1000)
  })
  it('ignores income and other months, and holds back expected bills', () => {
    const txs = [tx('2026-12-01', 99900, 'income'), tx('2026-10-03', 3100, 'home', 'Netflix'), tx('2026-11-03', 3100, 'home', 'netflix ')]
    const s = monthSummary(txs, budgets, '2026-12-01')
    expect(s.spent).toBe(0)
    expect(s.setAside).toBe(3100)
    expect(s.safeToday).toBe(900)
    expect(expectedBills([...txs, tx('2026-12-01', 3100, 'home', 'Netflix')], '2026-12')).toEqual([])
  })
  it('never offers rent money as spending money', () => {
    const b = { groceries: 31000, home: 90000 }
    expect(monthSummary([], b, '2026-12-01').safeToday).toBe(1000)
    expect(monthSummary([tx('2026-12-01', 80000, 'home')], b, '2026-12-01').safeToday).toBe(1000)
    expect(monthSummary([tx('2026-12-01', 93100, 'home')], b, '2026-12-01').safeToday).toBe(900)
  })
  it('does not mistake habits for bills', () => {
    const lunch = (d: string) => tx(d, 1200, 'eating', 'Lunch')
    expect(expectedBills([lunch('2026-10-02'), lunch('2026-11-02'), lunch('2026-11-09')], '2026-12')).toEqual([])
  })
})

describe('money that arrives irregularly', () => {
  const today = '2026-12-10'
  const cash = startCash([], 70000, 7, today)
  const safe = (txs: Tx[], plans = [] as Parameters<typeof cashSummary>[1], day = today) => cashSummary(txs, plans, cash, day)
  it('spreads what is in hand, and adds money the day it arrives', () => {
    expect(safe([]).safeToday).toBe(10000)
    expect(safe([tx(today, 7000, 'income')]).safeToday).toBe(11000)
    expect(safe([tx('2026-12-14', 7000, 'income')]).safeToday).toBe(10000)
  })
  it('takes spending off today first, then carries on from what is left', () => {
    expect(safe([tx(today, 4000)])).toMatchObject({ have: 66000, safeToday: 6000 })
    expect(safe([tx(today, 7000)], [], '2026-12-11').safeToday).toBe(9000)
  })
  it('works when nothing is in hand yet', () => expect(cashSummary([], [], startCash([], 0, 7, today), today)).toMatchObject({ have: 0, safeToday: 0 }))
  it('does not count entries twice when the balance is corrected', () => {
    const txs = [tx('2026-12-03', 999), tx(today, 4000), tx(today, 9000, 'income')]
    const c = startCash(txs, 50000, 7, today)
    expect(cashSummary(txs, [], c, today).have).toBe(50000)
    expect(cashSummary([...txs, tx(today, 1000)], [], c, today).have).toBe(49000)
  })
  it('holds back investments and bills only when they are close', () => {
    const plan = (day: number) => [{ id: 'bamboo', name: 'Bamboo', cents: 7000, day }]
    expect(safe([], plan(16)).held).toBe(7000)
    expect(safe([], plan(17)).held).toBe(0)
    expect(safe([], plan(3), '2026-12-29').held).toBe(14000) // still unsent for December, and due again on 3 January
    expect(safe([tx(today, 7000, 'transfer', 'Bamboo')], plan(16))).toMatchObject({ have: 63000, held: 0 })
    const rent = [tx('2026-10-12', 21000, 'home', 'Rent'), tx('2026-11-12', 21000, 'home', 'Rent')]
    expect(safe(rent)).toMatchObject({ held: 21000, safeToday: 7000 })
    expect(safe([...rent, tx(today, 21000, 'home', 'Rent')])).toMatchObject({ held: 0, safeToday: 7000 })
  })
})

describe('forecast and insights', () => {
  it('stays quiet in the first days', () => expect(forecast([tx('2026-12-01', 500)], '2026-12-04')).toBeNull())
  it('projects daily spending but not rent', () => {
    const f = forecast([tx('2026-12-02', 1000), tx('2026-12-01', 50000, 'home')], '2026-12-10')!
    expect(f.groceries).toBe(3100)
    expect(f.home).toBe(50000)
  })
  it('ranks overspending first', () => {
    const txs = [tx('2026-12-02', 5000), tx('2026-12-02', 2000, 'fun'), tx('2026-11-02', 9000, 'health'), tx('2026-12-02', 1000, 'health')]
    expect(insights(txs, { groceries: 4000, fun: 3000 }, '2026-12-10').map((i) => i.kind)).toEqual(['over', 'pace', 'down'])
  })
  it('adds up day by day', () => expect(cumulative([tx('2026-12-01', 1), tx('2026-12-03', 2)], '2026-12', 4)).toEqual([1, 1, 3, 3]))
})

describe('category guesses', () => {
  it('knows common words', () => { expect(guessCategory('Morning coffee', [])).toBe('eating'); expect(guessCategory('Uber Eats', [])).toBe('eating') })
  it('learns from past choices', () => expect(guessCategory('coffee beans', [tx('2026-12-01', 5, 'groceries', 'Coffee')])).toBe('groceries'))
  it('admits when it does not know', () => expect(guessCategory('zzz', [])).toBeNull())
})

describe('stored data', () => {
  const good = { txs: [tx('2026-12-01', 5)], budgets: { fun: 0 }, currency: 'USD', plans: [{ id: 'bamboo', name: 'Bamboo', cents: 500, day: 31 }], cash: { cents: -5, since: '2026-12-01', days: 7 } }
  it('reads data saved before plans and balances existed', () => expect(readData({ ...good, plans: undefined, cash: undefined })).toMatchObject({ plans: [], cash: null }))
  it('round-trips', () => expect(readData(JSON.parse(JSON.stringify(good)))).toEqual(good))
  it.each([null, {}, { ...good, currency: '<b>' }, { ...good, budgets: { nope: 1 } }, { ...good, txs: [{ ...good.txs[0], date: '2026-02-30' }] }, { ...good, txs: [{ ...good.txs[0], cents: 1.5 }] }, { ...good, txs: [good.txs[0], good.txs[0]] }, { ...good, plans: [{ ...good.plans[0], day: 32 }] }, { ...good, cash: { ...good.cash, days: 0 } }])('rejects damaged data %#', (v) => expect(() => readData(v)).toThrow())
})
