import { CalendarClock, ChartLine, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, House, List, Plus, Settings, Target, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { type Data, EXPENSE_CATEGORIES, type ExpenseCategory, cumulative, daysInMonth, forecast, type Insight, insights, isExpense, isoDay, monthOf, monthSummary, parseAmount, parseDay, shiftMonth, spentByCategory, splitBudget, sum, type Tx } from './budget'
import { BudgetSheet, RestoreButton, SettingsSheet, TxSheet } from './sheets'
import { getData, save, useData } from './store'
import { AmountField, Bar, CategoryIcon, categoryName, CurrencySelect, type Money, moneyIn } from './ui'

const TABS = [
  { id: 'home', name: 'Home', Icon: House },
  { id: 'activity', name: 'Activity', Icon: List },
  { id: 'budgets', name: 'Budgets', Icon: Target },
  { id: 'insights', name: 'Insights', Icon: ChartLine },
] as const
type Tab = (typeof TABS)[number]['id']
type Open = { kind: 'tx'; tx?: Tx } | { kind: 'budget'; id: ExpenseCategory | 'total' } | { kind: 'settings' } | null
type Toast = { text: string; undo: () => void }
type View = { data: Data; today: string; money: Money; open: (o: Open) => void; add: (tx: Tx) => boolean }

const currentTab = (): Tab => TABS.find((t) => `#${t.id}` === location.hash)?.id ?? 'home'
const monthName = (month: string, opts: Intl.DateTimeFormatOptions = { month: 'long' }) => parseDay(`${month}-01`).toLocaleDateString(undefined, opts)
const byNewest = (a: Tx, b: Tx) => b.date.localeCompare(a.date)

export function App() {
  const data = useData()
  const [tab, setTab] = useState(currentTab)
  const [open, setOpen] = useState<Open>(() => (location.hash === '#add' ? { kind: 'tx' } : null))
  const [toast, setToast] = useState<Toast | null>(null)
  const [today, setToday] = useState(() => isoDay(new Date()))

  useEffect(() => {
    const onHash = () => { setTab(currentTab()); scrollTo(0, 0) }
    const onWake = () => setToday(isoDay(new Date()))
    addEventListener('hashchange', onHash)
    document.addEventListener('visibilitychange', onWake)
    const timer = setInterval(onWake, 60_000)
    return () => {
      removeEventListener('hashchange', onHash)
      document.removeEventListener('visibilitychange', onWake)
      clearInterval(timer)
    }
  }, [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 7000)
    return () => clearTimeout(timer)
  }, [toast])

  const commit = (next: Data) => {
    const ok = save(next)
    if (!ok) alert('No room to save on this device. Nothing was changed.')
    return ok
  }
  const toastView = (
    <div className="toast-area" role="status">
      {toast && (
        <div className="toast">
          <span>{toast.text}</span>
          <button onClick={() => { toast.undo(); setToast(null) }}>Undo</button>
        </div>
      )}
    </div>
  )
  if (!data) return <Welcome commit={commit} />

  const put = (tx: Tx) => commit({ ...data, txs: data.txs.some((t) => t.id === tx.id) ? data.txs.map((t) => (t.id === tx.id ? tx : t)) : [...data.txs, tx] })
  const remove = (tx: Tx) => {
    if (!commit({ ...data, txs: data.txs.filter((t) => t.id !== tx.id) })) return
    setToast({ text: 'Entry deleted', undo: () => { const latest = getData(); if (latest) commit({ ...latest, txs: [...latest.txs, tx] }) } })
  }
  const view: View = { data, today, money: moneyIn(data.currency), open: setOpen, add: put }
  const closed = () => setOpen(null)
  const Page = { home: Home, activity: Activity, budgets: Budgets, insights: Insights }[tab]
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <img className="nav-logo" src="/logo.svg" alt="" width="40" height="40" />
        {TABS.map(({ id, name, Icon }) => (
          <a key={id} href={`#${id}`} aria-current={tab === id ? 'page' : undefined} className={`nav-${id}`}><Icon size={24} aria-hidden="true" /><span>{name}</span></a>
        ))}
        <button className="nav-add" onClick={() => setOpen({ kind: 'tx' })} aria-label="Add entry"><Plus size={26} aria-hidden="true" /><span>Add entry</span></button>
      </nav>
      <main key={tab} className="page"><Page {...view} /></main>
      {open?.kind === 'tx' && <TxSheet data={data} tx={open.tx} onSave={put} onDelete={remove} onClosed={closed} />}
      {open?.kind === 'budget' && <BudgetSheet data={data} id={open.id} onSave={commit} onClosed={closed} />}
      {open?.kind === 'settings' && <SettingsSheet data={data} onSave={commit} onClosed={closed} />}
      {toastView}
    </div>
  )
}

function Welcome({ commit }: { commit: (d: Data) => boolean }) {
  const [currency, setCurrency] = useState('USD')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  return (
    <main className="welcome">
      <img src="/logo.svg" alt="" width="72" height="72" />
      <h1>Know what’s safe to spend today</h1>
      <p>Pick what you’d like to spend in a month. BudTrack splits it up and tells you how much is left each day.</p>
      <form className="card stack" noValidate onSubmit={(e) => {
        e.preventDefault()
        const cents = parseAmount(amount)
        if (!cents) return setError('Enter an amount above zero, like 2000')
        if (commit({ txs: [], budgets: splitBudget(cents), currency })) void navigator.storage?.persist?.()
      }}>
        <AmountField label="Monthly budget" currency={currency} value={amount} onChange={(v) => { setAmount(v); setError('') }} error={error} />
        <CurrencySelect value={currency} onChange={setCurrency} />
        <button className="btn">Start tracking</button>
        <RestoreButton current={null} />
      </form>
      <p className="hint">No account needed. Everything stays on this device.</p>
    </main>
  )
}

function Row({ tx, money, open, showDate }: { tx: Tx; money: Money; open: View['open']; showDate?: boolean }) {
  const name = categoryName(tx.category)
  const sub = [tx.note && name, showDate && parseDay(tx.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')
  return (
    <li>
      <button className="row" onClick={() => open({ kind: 'tx', tx })}>
        <CategoryIcon id={tx.category} />
        <span className="row-text"><b>{tx.note || name}</b>{sub && <small>{sub}</small>}</span>
        <span className={`num ${isExpense(tx) ? '' : 'plus'}`}>{isExpense(tx) ? '' : '+'}{money(tx.cents)}</span>
      </button>
    </li>
  )
}

function InsightCard({ item, money, today }: { item: Insight; money: Money; today: string }) {
  const name = categoryName(item.category)
  const last = monthName(shiftMonth(monthOf(today), -1))
  const [Icon, text] = {
    over: [CircleAlert, `${name} is ${money(item.cents)} over its limit`] as const,
    pace: [TriangleAlert, `${name} is heading ${money(item.cents)} over its limit`] as const,
    up: [TriangleAlert, `${name} is up ${money(item.cents)} on this point in ${last}`] as const,
    down: [CircleCheck, `${name} is down ${money(item.cents)} on this point in ${last}`] as const,
  }[item.kind]
  return <li className={`note ${item.tone}`}><Icon size={20} aria-hidden="true" /><span>{text}</span></li>
}

function Home({ data, today, money, open, add }: View) {
  const s = monthSummary(data.txs, data.budgets, today)
  const over = s.left < 0
  const daysLeft = s.days - s.day + 1
  const alerts = insights(data.txs, data.budgets, today).filter((i) => i.tone !== 'good').slice(0, 2)
  const recent = [...data.txs].reverse().sort(byNewest).slice(0, 5)
  const [label, amount] = !s.budget ? ['Spent this month', s.spent] : over ? ['Over budget this month', -s.left] : s.safeToday < 0 ? ['Past today’s share by', -s.safeToday] : ['Safe to spend today', s.safeToday]
  return (
    <>
      <header className="page-head">
        <h1>{monthName(s.month)}</h1>
        <button className="icon-btn" aria-label="Settings" onClick={() => open({ kind: 'settings' })}><Settings size={24} aria-hidden="true" /></button>
      </header>
      <div className="columns">
        <div className="stack">
          <section className="hero" aria-label="This month">
            <p>{label}</p>
            <strong>{money(amount)}</strong>
            {s.budget > 0 ? (
              <>
                <Bar value={s.spent} max={s.budget} mark={s.day / s.days} />
                <p className="hero-foot"><span>{money(s.spent)} of {money(s.budget)} spent</span><span>{daysLeft === 1 ? 'Last day' : `${daysLeft} days left`}</span></p>
                {s.setAside > 0 && <p className="hero-foot">{money(s.setAside)} is set aside for home and bills</p>}
              </>
            ) : <button className="btn" onClick={() => open({ kind: 'budget', id: 'total' })}>Set a monthly budget</button>}
          </section>
          {s.income > 0 && (
            <dl className="pair card">
              <div><dt>Money in</dt><dd className="num">{money(s.income)}</dd></div>
              <div><dt>{s.income >= s.spent ? 'Kept so far' : 'Spent beyond income'}</dt><dd className="num">{money(Math.abs(s.income - s.spent))}</dd></div>
            </dl>
          )}
          {alerts.length > 0 && <ul className="notes" aria-label="Worth a look">{alerts.map((i) => <InsightCard key={i.category} item={i} money={money} today={today} />)}</ul>}
          {s.bills.length > 0 && (
            <section className="card">
              <h2><CalendarClock size={20} aria-hidden="true" />Still to come</h2>
              <p className="hint">You paid these in each of the last two months, so today’s number already allows for them.</p>
              <ul className="rows">
                {s.bills.map((b) => (
                  <li key={b.id} className="row">
                    <CategoryIcon id={b.category} />
                    <span className="row-text"><b>{b.note}</b><small>{money(b.cents)}</small></span>
                    <button className="btn small" aria-label={`Mark ${b.note} as paid today`} onClick={() => add({ ...b, id: crypto.randomUUID(), date: today })}>Paid</button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <section className="card">
          <h2>Latest</h2>
          {recent.length ? (
            <>
              <ul className="rows">{recent.map((t) => <Row key={t.id} tx={t} money={money} open={open} showDate />)}</ul>
              <a className="more" href="#activity">See all activity</a>
            </>
          ) : (
            <div className="empty">
              <p>Add the first thing you spent today and watch the number above adjust.</p>
              <button className="btn" onClick={() => open({ kind: 'tx' })}><Plus size={18} aria-hidden="true" />Add entry</button>
            </div>
          )}
        </section>
      </div>
    </>
  )
}

function Activity({ data, today, money, open }: View) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const found = [...data.txs].reverse().sort(byNewest).filter((t) => !q || `${t.note} ${categoryName(t.category)}`.toLowerCase().includes(q))
  const days = Map.groupBy(found, (t) => t.date)
  const yesterday = isoDay(new Date(parseDay(today).setDate(+today.slice(8) - 1)))
  const title = (d: string) =>
    d === today ? 'Today' : d === yesterday ? 'Yesterday' : parseDay(d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: d.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })
  return (
    <>
      <header className="page-head"><h1>Activity</h1></header>
      <label className="field"><span>Search</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Coffee, transport…" /></label>
      {q && <p className="hint" role="status">{found.length} found, {money(sum(found.filter(isExpense)))} spent</p>}
      {[...days].map(([day, txs]) => (
        <section key={day} className="day">
          <h2>{title(day)}{txs.some(isExpense) && <span className="num">{money(sum(txs.filter(isExpense)))}</span>}</h2>
          <ul className="rows card">{txs.map((t) => <Row key={t.id} tx={t} money={money} open={open} />)}</ul>
        </section>
      ))}
      {!found.length && <div className="empty card"><p>{q ? 'Nothing matches that search.' : 'Your entries will be listed here by day.'}</p>{!q && <button className="btn" onClick={() => open({ kind: 'tx' })}><Plus size={18} aria-hidden="true" />Add entry</button>}</div>}
    </>
  )
}

function Budgets({ data, today, money, open }: View) {
  const s = monthSummary(data.txs, data.budgets, today)
  return (
    <>
      <header className="page-head"><h1>Budgets</h1></header>
      <button className="card total" onClick={() => open({ kind: 'budget', id: 'total' })}>
        <span><small>Each month</small><strong className="num">{money(s.budget)}</strong></span><span className="link">Change</span>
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

function Insights({ data, today, money }: View) {
  const thisMonth = monthOf(today)
  const [month, setMonth] = useState(thisMonth)
  const current = month === thisMonth
  const txs = data.txs.filter((t) => monthOf(t.date) === month)
  const spent = sum(txs.filter(isExpense))
  const byCategory = Object.entries(spentByCategory(txs)).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]) as [ExpenseCategory, number][]
  const notes = current ? insights(data.txs, data.budgets, today) : []
  const ahead = current ? forecast(data.txs, today) : null
  const end = ahead && Object.values(ahead).reduce((a, b) => a + b, 0)
  const budget = Object.values(data.budgets).reduce((a, b) => a + b, 0)
  return (
    <>
      <header className="page-head">
        <h1>Insights</h1>
        <div className="stepper">
          <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={22} aria-hidden="true" /></button>
          <span aria-live="polite">{monthName(month, { month: 'short', year: 'numeric' })}</span>
          <button className="icon-btn" aria-label="Next month" disabled={current} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={22} aria-hidden="true" /></button>
        </div>
      </header>
      <div className="columns">
        <div className="stack">
          <section className="card">
            <h2>Spending so far</h2>
            {end !== null && end > 0 && <p className="hint">On track to finish around {money(Math.round(end / 100) * 100)}{budget > 0 && `, ${money(Math.abs(Math.round((budget - end) / 100) * 100))} ${end > budget ? 'over' : 'under'} budget`}.</p>}
            <PaceChart key={month} txs={data.txs} month={month} through={current ? +today.slice(8) : daysInMonth(month)} money={money} />
          </section>
          {notes.length > 0 && <ul className="notes" aria-label="What stands out">{notes.map((i) => <InsightCard key={i.category} item={i} money={money} today={today} />)}</ul>}
        </div>
        <section className="card">
          <h2>Where it went</h2>
          {byCategory.length ? (
            <ul className="shares">
              {byCategory.map(([id, cents]) => (
                <li key={id}>
                  <CategoryIcon id={id} /><b>{categoryName(id)}</b><span className="num">{money(cents)}<small> {Math.round((cents / spent) * 100)}%</small></span>
                  <Bar value={cents} max={byCategory[0][1]} />
                </li>
              ))}
            </ul>
          ) : <p className="empty">Nothing spent in {monthName(month)}.</p>}
        </section>
      </div>
    </>
  )
}

/** Running spend against the month before. The range input makes the readout work by hover, touch and keyboard. */
function PaceChart({ txs, month, through, money }: { txs: Tx[]; month: string; through: number; money: Money }) {
  const before = shiftMonth(month, -1)
  const now = cumulative(txs, month, through)
  const then = cumulative(txs, before)
  const days = Math.max(daysInMonth(month), then.length)
  const [day, setDay] = useState(through)
  const wasThrough = useRef(through)
  useEffect(() => {
    if (wasThrough.current !== through) setDay((wasThrough.current = through))
  }, [through])
  const max = Math.max(...now, ...then, 1)
  const x = (d: number) => ((d - 1) / (days - 1)) * 100
  const y = (c: number) => 100 - (c / max) * 100
  const path = (v: number[]) => v.map((c, i) => `${i ? 'L' : 'M'}${x(i + 1)} ${y(c)}`).join('')
  const nowAt = day <= through ? now[day - 1] : null
  const thenAt = then[Math.min(day, then.length) - 1]
  const names = [monthName(month), monthName(before)]
  return (
    <div className="pace">
      <dl>
        <div><dt><i className="key now" />{names[0]}</dt><dd className="num">{nowAt === null ? 'Not yet' : money(nowAt)}</dd></div>
        <div><dt><i className="key then" />{names[1]}</dt><dd className="num">{money(thenAt)}</dd></div>
        <div><dt>By day</dt><dd className="num">{day}</dd></div>
      </dl>
      <div className="plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="area" d={`${path(now)}L${x(through)} 100L0 100Z`} />
          <path className="then" d={path(then)} />
          <path className="now" d={path(now)} />
        </svg>
        <i className="cross" style={{ left: `${x(day)}%` }} />
        {nowAt !== null && <i className="dot" style={{ left: `${x(day)}%`, top: `${y(nowAt)}%` }} />}
        <input type="range" min={1} max={days} value={day} aria-label="Day of the month"
          aria-valuetext={`Day ${day}: ${nowAt === null ? '' : `${money(nowAt)} in ${names[0]}, `}${money(thenAt)} in ${names[1]}`}
          onChange={(e) => setDay(+e.target.value)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            if (e.pointerType === 'mouse') setDay(Math.min(days, Math.max(1, Math.round(((e.clientX - box.left) / box.width) * (days - 1)) + 1)))
          }} />
      </div>
      <div className="axis" aria-hidden="true"><span>1</span><span>{Math.round((days + 1) / 2)}</span><span>{days}</span></div>
    </div>
  )
}
