import { Bank, CalendarCheck, CloudSlash, Coins, DeviceMobile, Gear, Plus, UserCircle, X } from '@phosphor-icons/react'
import { useState } from 'react'
import { cashSummary, type Category, EXPENSE_CATEGORIES, insights, isExpense, isIncome, isoDay, monthOf, monthSummary, parseDay, planDone, sum, type Tx } from './budget'
import { useCloud } from './cloud'
import { InsightCard } from './insights'
import { PlanRow } from './invest'
import { installApp, useCanInstall } from './store'
import { Bar, CategoryIcon, categoryName, monthName, Row, type View } from './ui'

const byNewest = (a: Tx, b: Tx) => b.date.localeCompare(a.date)
const LIMIT = 100

const INSTALL_HIDDEN = 'budtrack-install-hidden'

export function Home(view: View) {
  const { data, today, money, open, commit } = view
  const cloud = useCloud()
  const canInstall = useCanInstall()
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(INSTALL_HIDDEN))
  const toInvest = data.plans.filter((p) => !planDone(data.txs, p, monthOf(today)))
  const s = monthSummary(data.txs, data.budgets, today)
  const cash = data.cash && cashSummary(data.txs, data.plans, data.cash, today)
  const over = s.left < 0
  const daysLeft = s.days - s.day + 1
  const alerts = insights(data.txs, data.budgets, today).filter((i) => i.tone !== 'good').slice(0, 3)
  const recent = [...data.txs].reverse().sort(byNewest).slice(0, 6)
  const [label, amount] = cash
    ? cash.have < 0 ? ['Spent more than came in', -cash.have] : cash.free < 0 ? ['Still needed for bills and investing', -cash.free] : cash.safeToday < 0 ? ['Past today’s share by', -cash.safeToday] : ['Safe to spend today', cash.safeToday]
    : !s.budget ? ['Spent this month', s.spent] : over ? ['Over budget this month', -s.left] : s.safeToday < 0 ? ['Past today’s share by', -s.safeToday] : ['Safe to spend today', s.safeToday]
  const tight = EXPENSE_CATEGORIES.map((c) => ({ ...c, cap: data.budgets[c.id] ?? 0, spent: s.byCategory[c.id] })).filter((c) => c.cap > 0).sort((a, b) => b.spent / b.cap - a.spent / a.cap).slice(0, 4)
  return (
    <>
      <header className="page-head">
        <h1>{monthName(s.month)}</h1>
        <div className="head-actions">
          {cloud.ready && !cloud.user && <button className="btn quiet small" onClick={() => open({ kind: 'account' })}><UserCircle size={20} aria-hidden="true" />Sign in</button>}
          {cloud.user && (cloud.state === 'offline' || cloud.state === 'error') && <button className="btn quiet small" onClick={() => open({ kind: 'settings' })}><CloudSlash size={20} aria-hidden="true" />{cloud.state === 'offline' ? 'Offline' : 'Not saved'}</button>}
          <button className="icon-btn" aria-label="Settings" onClick={() => open({ kind: 'settings' })}><Gear size={24} aria-hidden="true" /></button>
        </div>
      </header>
      <div className="home">
        <section className="hero" aria-label="This month">
          <p>{label}</p>
          <strong>{money(amount)}</strong>
          {data.cash && cash ? (
            <>
              <p>{money(cash.have)} to last {data.cash.days} days{cash.held > 0 && `, ${money(cash.held)} of it held for bills and investing`}</p>
              <button className="btn" onClick={() => open({ kind: 'tx', income: true })}><Plus size={20} aria-hidden="true" />Add money that came in</button>
            </>
          ) : s.budget > 0 ? (
            <>
              <p>{daysLeft === 1 ? 'Last day of the month' : `${daysLeft} days left`}{s.setAside > 0 && `, ${money(s.setAside)} set aside for bills`}</p>
              <Bar value={s.spent} max={s.budget} mark={s.day / s.days} />
            </>
          ) : <button className="btn" onClick={() => open({ kind: 'budget', id: 'total' })}>Set up your money</button>}
          <dl>
            <div><dt>Spent</dt><dd className="num">{money(s.spent, true)}</dd></div>
            <div><dt>{cash ? 'You have' : over ? 'Over by' : 'Left'}</dt><dd className="num">{money(cash ? cash.have : Math.abs(s.left), true)}</dd></div>
            <div><dt>Money in</dt><dd className="num">{money(s.income, true)}</dd></div>
          </dl>
        </section>

        {tight.length > 0 && (
          <section className="card glance">
            <div className="card-head"><h2>Budgets to watch</h2><a className="link" href="#budgets">All budgets</a></div>
            <ul className="shares">
              {tight.map((c) => (
                <li key={c.id}>
                  <CategoryIcon id={c.id} /><b>{c.name}</b><span className={`num ${c.spent > c.cap ? 'bad' : ''}`}>{c.spent > c.cap ? `${money(c.spent - c.cap, true)} over` : `${money(c.cap - c.spent, true)} left`}</span>
                  <Bar value={c.spent} max={c.cap} tone={c.spent > c.cap ? 'danger' : ''} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="card latest">
          <div className="card-head"><h2>Latest</h2>{recent.length > 0 && <a className="link" href="#activity">All activity</a>}</div>
          {recent.length ? <ul className="rows">{recent.map((t) => <Row key={t.id} tx={t} money={money} open={open} showDate />)}</ul> : (
            <div className="empty">
              <p>Add the first thing you spent today, or bring in a year of bank history to see your habits.</p>
              <button className="btn" onClick={() => open({ kind: 'tx' })}><Plus size={20} aria-hidden="true" />Add entry</button>
              <a className="btn quiet" href="#import"><Bank size={20} aria-hidden="true" />Add bank history</a>
            </div>
          )}
        </section>

        {(alerts.length > 0 || s.bills.length > 0 || toInvest.length > 0 || !data.plans.length || (canInstall && !hidden)) && (
          <div className="stack side">
            {canInstall && !hidden && (
              <section className="card promo">
                <span className="tile" aria-hidden="true"><DeviceMobile size={20} /></span>
                <span className="row-text"><b>Install BudTrack</b><small>Opens from your home screen, even offline</small></span>
                <button className="btn small" onClick={installApp}>Install</button>
                <button className="icon-btn" aria-label="Hide" onClick={() => { localStorage.setItem(INSTALL_HIDDEN, '1'); setHidden(true) }}><X size={20} aria-hidden="true" /></button>
              </section>
            )}
            {alerts.length > 0 && <ul className="notes" aria-label="Worth a look">{alerts.map((i) => <InsightCard key={i.category} item={i} money={money} today={today} />)}</ul>}
            {s.bills.length > 0 && (
              <section className="card">
                <h2><CalendarCheck size={22} aria-hidden="true" />Still to come</h2>
                <p className="hint">You paid these in each of the last two months. {cash ? 'Money is held back for them as they get close.' : 'Today’s number already allows for them.'}</p>
                <ul className="rows">
                  {s.bills.slice(0, 6).map((b) => (
                    <li key={b.id} className="row">
                      <CategoryIcon id={b.category} />
                      <span className="row-text"><b>{b.note}</b><small>{money(b.cents)}</small></span>
                      <button className="btn quiet small" aria-label={`Mark ${b.note} as paid today`} onClick={() => commit({ ...data, txs: [...data.txs, { ...b, id: crypto.randomUUID(), date: today }] })}>Paid</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {toInvest.length > 0 && (
              <section className="card">
                <div className="card-head"><h2><Coins size={22} aria-hidden="true" />Invest this month</h2><a className="link" href="#invest">Manage</a></div>
                <ul className="rows">{toInvest.map((p) => <PlanRow key={p.id} plan={p} {...view} />)}</ul>
              </section>
            )}
            {!data.plans.length && (
              <a className="card promo" href="#invest">
                <span className="tile" aria-hidden="true"><Coins size={20} /></span>
                <span className="row-text"><b>Invest every month</b><small>Set reminders for your platforms</small></span>
                <span className="link">Set up</span>
              </a>
            )}
          </div>
        )}
      </div>
    </>
  )
}

export function Activity({ data, today, money, open }: View) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category | ''>('')
  const [month, setMonth] = useState('')
  const [limit, setLimit] = useState(LIMIT)
  const q = query.trim().toLowerCase()
  const months = [...new Set(data.txs.map((t) => monthOf(t.date)))].sort().reverse()
  const found = [...data.txs].reverse().sort(byNewest).filter((t) => (!category || t.category === category) && (!month || monthOf(t.date) === month) && (!q || `${t.note} ${categoryName(t.category)}`.toLowerCase().includes(q)))
  const days = Map.groupBy(found.slice(0, limit), (t) => t.date)
  const yesterday = isoDay(new Date(parseDay(today).setDate(+today.slice(8) - 1)))
  const title = (d: string) =>
    d === today ? 'Today' : d === yesterday ? 'Yesterday' : parseDay(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: d.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })
  const filter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setLimit(LIMIT) }
  return (
    <>
      <header className="page-head"><h1>Activity</h1><a className="btn quiet small" href="#import"><Bank size={20} aria-hidden="true" />Add bank history</a></header>
      <div className="filters">
        <label className="field"><span>Search</span><input type="search" value={query} onChange={(e) => filter(setQuery)(e.target.value)} placeholder="Coffee, transport…" /></label>
        <label className="field"><span>Category</span>
          <select value={category} onChange={(e) => filter(setCategory)(e.target.value as Category | '')}>
            <option value="">All</option>{[...EXPENSE_CATEGORIES.map((c) => c.id), 'income' as const, 'transfer' as const].map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
          </select>
        </label>
        <label className="field"><span>Month</span>
          <select value={month} onChange={(e) => filter(setMonth)(e.target.value)}>
            <option value="">All</option>{months.map((m) => <option key={m} value={m}>{monthName(m, { month: 'short', year: 'numeric' })}</option>)}
          </select>
        </label>
      </div>
      {found.length > 0 && <p className="hint" role="status">{found.length} {found.length === 1 ? 'entry' : 'entries'}, {money(sum(found.filter(isExpense)))} out, {money(sum(found.filter(isIncome)))} in</p>}
      {[...days].map(([day, txs]) => (
        <section key={day} className="day">
          <h2>{title(day)}{txs.some(isExpense) && <span className="num">{money(sum(txs.filter(isExpense)))}</span>}</h2>
          <ul className="rows card">{txs.map((t) => <Row key={t.id} tx={t} money={money} open={open} />)}</ul>
        </section>
      ))}
      {found.length > limit && <button className="btn quiet" onClick={() => setLimit(limit + LIMIT)}>Show older entries</button>}
      {!found.length && <div className="empty card"><p>{data.txs.length ? 'Nothing matches those filters.' : 'Your entries will be listed here by day.'}</p>{!data.txs.length && <button className="btn" onClick={() => open({ kind: 'tx' })}><Plus size={20} aria-hidden="true" />Add entry</button>}</div>}
    </>
  )
}

export function Budgets({ data, today, money, open }: View) {
  const s = monthSummary(data.txs, data.budgets, today)
  const cash = data.cash && cashSummary(data.txs, data.plans, data.cash, today)
  return (
    <>
      <header className="page-head"><h1>Budgets</h1><a className="btn quiet small" href="#year">Suggest limits</a></header>
      <button className="card total" onClick={() => open({ kind: 'budget', id: 'total' })}>
        <span><small>{cash ? 'You have now' : 'Each month'}</small><strong className="num">{money(cash ? cash.have : s.budget)}</strong></span>
        {cash ? <span className="total-bar"><small>{money(s.spent)} spent and {money(s.income)} in this month</small></span> : <span className="total-bar"><small>{money(s.spent)} spent so far</small><Bar value={s.spent} max={s.budget} mark={s.budget ? s.day / s.days : undefined} tone={s.left < 0 ? 'danger' : ''} /></span>}
        <span className="link">Change</span>
      </button>
      <ul className="budgets">
        {EXPENSE_CATEGORIES.map(({ id, name }) => {
          const cap = data.budgets[id] ?? 0
          const spent = s.byCategory[id]
          const left = cap - spent
          const status = !cap ? (spent ? `${money(spent)} spent, no limit` : 'No limit') : left < 0 ? `${money(-left)} over` : `${money(left)} left`
          return (
            <li key={id}>
              <button className="card budget" onClick={() => open({ kind: 'budget', id })}>
                <CategoryIcon id={id} />
                <span className="row-text"><b>{name}</b><small className={cap && left < 0 ? 'bad' : ''}>{status}</small></span>
                <span className="num">{cap ? money(cap) : ''}</span>
                {cap > 0 && <Bar value={spent} max={cap} tone={left < 0 ? 'danger' : spent > cap * 0.85 ? 'warn' : ''} />}
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
