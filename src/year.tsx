import { Bank, Coins, Receipt, ShoppingCartSimple, TrendUp, WarningCircle, type Icon } from '@phosphor-icons/react'
import { useState } from 'react'
import { type Habit, yearReview } from './analysis'
import { EXPENSE_CATEGORIES, budgetTotal } from './budget'
import { getData } from './store'
import { CategoryIcon, categoryName, type Money, monthName, type View } from './ui'

const percent = (v: number) => `${Math.round(v * 100)}%`

function advice(h: Habit, months: number, money: Money): [Icon, string, string] {
  switch (h.kind) {
    case 'overspent':
      return [WarningCircle, `You spent more than you earned in ${h.months} of ${h.of} months`, `Those months ran ${money(h.cents, true)} over. Set the limits below, and check Safe to spend before any larger purchase.`]
    case 'saving':
      return [Coins, h.rate > 0 ? `You kept ${percent(h.rate)} of your income` : 'Nothing was left over from your income', `A common goal is 20%. For you that means keeping ${money(h.gap, true)} more a month. Move it to savings on payday, before you can spend it.`]
    case 'small':
      return [ShoppingCartSimple, `${h.count} purchases under ${money(h.under)} came to ${money(h.cents, true)}`, `Small buys are easy to forget. Halving them would free about ${money(h.cents / 2 / months, true)} a month.`]
    case 'creep':
      return [TrendUp, `${categoryName(h.category)} is creeping up`, `It averaged ${money(h.now, true)} a month over the last three months, up from ${money(h.before, true)} before. Decide if that was on purpose; if not, set its limit back.`]
    case 'fees':
      return [Bank, `Bank fees and charges cost you ${money(h.cents, true)}`, `That was ${h.count} separate charges. Ask your bank about a lower-fee account, and avoid overdrafts and small repeated transfers.`]
    case 'payday':
      return [Receipt, `${percent(h.share)} of everyday spending happens within five days of payday`, `An even pace would be about ${percent(h.fair)}. Wait two days before buying anything you don’t need, and spend by the daily number on Home.`]
  }
}

export function Year({ data, today, money, commit, notify }: View) {
  const [allRegular, setAllRegular] = useState(false)
  const r = yearReview(data.txs, today)
  if (!r)
    return (
      <section className="card empty">
        <Bank size={40} weight="light" aria-hidden="true" />
        <h2>See your habits across a year</h2>
        <p>Add your bank history to find out where your money goes, which payments repeat, and what to change first.</p>
        <a className="btn" href="#import">Add bank history</a>
      </section>
    )
  const n = r.months.length
  const regularTotal = r.regular.reduce((a, b) => a + b.monthly, 0)
  const plan = budgetTotal(r.plan)
  const apply = () => {
    const before = data.budgets
    if (!commit({ ...data, budgets: r.plan })) return
    notify({ text: 'Limits updated', undo: () => { const now = getData(); if (now) commit({ ...now, budgets: before }) } })
  }
  const range = n === 1 ? monthName(r.months[0].month, { month: 'long', year: 'numeric' }) : `${monthName(r.months[0].month, { month: 'short', year: 'numeric' })} to ${monthName(r.months[n - 1].month, { month: 'short', year: 'numeric' })}`
  return (
    <div className="columns wide-left">
      <section className="hero span">
        <p>{range}{n < 12 && `, ${n} full ${n === 1 ? 'month' : 'months'}`}</p>
        <strong>{r.income ? money(Math.abs(r.kept), true) : money(r.spent, true)}</strong>
        <p>{!r.income ? 'spent. Add your income to see how much you keep.' : r.kept >= 0 ? `kept, ${percent(r.rate!)} of what came in` : 'spent beyond what came in'}</p>
        {r.split && (
          <ul className="split">
            {([['Needs', r.split.needs, 50, 'Home, groceries, transport, health'], ['Wants', r.split.wants, 30, 'Everything else'], ['Kept', Math.max(0, r.split.saved), 20, 'Not spent']] as const).map(([name, v, goal, what]) => (
              <li key={name}>
                <span><b>{name}</b> <small>{what}</small></span><b className="num">{percent(v)}</b>
                <div className="bar" aria-hidden="true"><div className="bar-track"><div className="bar-fill" style={{ transform: `translateX(${Math.min(0, v * 100 - 100)}%)` }} /></div><i style={{ left: `${goal}%` }} /></div>
                <small>{name === 'Kept' ? 'Aim for' : 'Try to stay under'} {goal}%</small>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>What to change first</h2>
        {r.habits.length ? (
          <ol className="habits">
            {r.habits.map((h, i) => {
              const [Glyph, title, text] = advice(h, n, money)
              return <li key={i}><span className="tile" aria-hidden="true"><Glyph size={20} /></span><div><b>{title}</b><p>{text}</p></div></li>
            })}
          </ol>
        ) : <p className="hint">Nothing worrying here. You keep a healthy share of your income and no category is climbing.</p>}
      </section>

      <MonthsChart months={r.months} money={money} />

      <section className="card">
        <h2>A budget based on your year</h2>
        <p className="hint">Needs stay at their usual level and wants are trimmed. Total {money(plan, true)} a month; you averaged {money(r.spent / n, true)}.</p>
        <table className="plan">
          <thead><tr><th scope="col">Category</th><th scope="col">Average</th><th scope="col">Suggested</th></tr></thead>
          <tbody>
            {EXPENSE_CATEGORIES.filter((c) => r.byCategory[c.id]).map((c) => (
              <tr key={c.id}><th scope="row">{c.name}</th><td className="num">{money(r.byCategory[c.id] / n, true)}</td><td className="num">{money(r.plan[c.id]!, true)}</td></tr>
            ))}
          </tbody>
        </table>
        <button className="btn" onClick={apply}>Use these limits</button>
      </section>

      <div className="stack">
        {r.regular.length > 0 && (
          <section className="card">
            <h2>Regular payments</h2>
            <p className="hint">About {money(regularTotal, true)} a month, {money(regularTotal * 12, true)} a year. Cancel any you no longer use.</p>
            <ul className="rows">
              {(allRegular ? r.regular : r.regular.slice(0, 6)).map((p) => (
                <li key={p.note} className="row"><CategoryIcon id={p.category} /><span className="row-text"><b>{p.note}</b><small>{money(p.monthly * 12, true)} a year</small></span><span className="num">{money(p.monthly)}</span></li>
              ))}
            </ul>
            {!allRegular && r.regular.length > 6 && <button className="more" onClick={() => setAllRegular(true)}>Show all {r.regular.length}</button>}
          </section>
        )}
        <section className="card">
          <h2>Where most of it goes</h2>
          <ul className="rows">
            {r.payees.map((p) => (
              <li key={p.note} className="row"><CategoryIcon id={p.category} /><span className="row-text"><b>{p.note}</b><small>{p.count === 1 ? 'Once' : `${p.count} times`}</small></span><span className="num">{money(p.cents, true)}</span></li>
            ))}
          </ul>
        </section>
      </div>
      <p className="hint span">Based only on finished months and the categories you chose. It’s guidance for budgeting, not professional financial advice.</p>
    </div>
  )
}

function MonthsChart({ months, money }: { months: { month: string; income: number; spent: number }[]; money: Money }) {
  const [at, setAt] = useState(months.length - 1)
  const max = Math.max(...months.flatMap((m) => [m.income, m.spent]), 1)
  const m = months[Math.min(at, months.length - 1)]
  return (
    <section className="card">
      <h2>In and out by month</h2>
      <dl className="readout" aria-live="polite">
        <div><dt>{monthName(m.month, { month: 'short', year: 'numeric' })}</dt><dd className="num">{m.income >= m.spent ? '+' : '−'}{money(Math.abs(m.income - m.spent), true)}</dd></div>
        <div><dt><i className="swatch in" />In</dt><dd className="num">{money(m.income, true)}</dd></div>
        <div><dt><i className="swatch out" />Out</dt><dd className="num">{money(m.spent, true)}</dd></div>
      </dl>
      <div className="months">
        {months.map((x, i) => (
          <button key={x.month} aria-pressed={i === at} aria-label={`${monthName(x.month, { month: 'long', year: 'numeric' })}: ${money(x.income, true)} in, ${money(x.spent, true)} out`} onClick={() => setAt(i)} onPointerEnter={(e) => e.pointerType === 'mouse' && setAt(i)}>
            <span><i className="in" style={{ height: `${(x.income / max) * 100}%` }} /><i className="out" style={{ height: `${(x.spent / max) * 100}%` }} /></span>
            <small>{monthName(x.month, { month: 'narrow' })}</small>
          </button>
        ))}
      </div>
    </section>
  )
}
