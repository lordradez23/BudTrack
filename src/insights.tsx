import { CaretLeft, CaretRight, CheckCircle, Warning, WarningCircle } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { type Budgets, cumulative, daysInMonth, type ExpenseCategory, forecast, type Insight, insights, isExpense, monthOf, shiftMonth, spentByCategory, sum, type Tx } from './budget'
import { Bar, CategoryIcon, categoryName, type Money, monthName, Segments, type View } from './ui'
import { Year } from './year'

export function InsightCard({ item, money, today }: { item: Insight; money: Money; today: string }) {
  const name = categoryName(item.category)
  const last = monthName(shiftMonth(monthOf(today), -1))
  const [Icon, text] = {
    over: [WarningCircle, `${name} is ${money(item.cents)} over its limit`] as const,
    pace: [Warning, `${name} is heading ${money(item.cents)} over its limit`] as const,
    up: [Warning, `${name} is up ${money(item.cents)} on this point in ${last}`] as const,
    down: [CheckCircle, `${name} is down ${money(item.cents)} on this point in ${last}`] as const,
  }[item.kind]
  return <li className={`note ${item.tone}`}><Icon size={20} aria-hidden="true" /><span>{text}</span></li>
}

export function Insights(view: View) {
  const year = location.hash === '#year'
  return (
    <>
      <header className="page-head"><h1>Insights</h1>
        <Segments label="Period" value={year ? 'year' : 'month'} options={[['month', 'Month'], ['year', 'Past year']]} onChange={(v) => { location.hash = v === 'year' ? 'year' : 'insights' }} />
      </header>
      {year ? <Year {...view} /> : <Month {...view} />}
    </>
  )
}

function Month({ data, today, money }: View) {
  const thisMonth = monthOf(today)
  const [month, setMonth] = useState(thisMonth)
  const current = month === thisMonth
  const txs = data.txs.filter((t) => monthOf(t.date) === month)
  const spent = sum(txs.filter(isExpense))
  const byCategory = Object.entries(spentByCategory(txs)).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]) as [ExpenseCategory, number][]
  const notes = current ? insights(data.txs, data.budgets, today) : []
  const ahead = current ? forecast(data.txs, today) : null
  const end = ahead && Object.values(ahead).reduce((a, b) => a + b, 0)
  // Category limits are not a full budget when money is spent as it comes in.
  const budget = data.cash ? 0 : Object.values(data.budgets satisfies Budgets).reduce((a, b) => a + b, 0)
  return (
    <div className="columns wide-left">
      <section className="card">
        <div className="card-head">
          <h2>Spending</h2>
          <div className="stepper">
            <button className="icon-btn" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><CaretLeft size={20} aria-hidden="true" /></button>
            <span aria-live="polite">{monthName(month, { month: 'short', year: 'numeric' })}</span>
            <button className="icon-btn" aria-label="Next month" disabled={current} onClick={() => setMonth(shiftMonth(month, 1))}><CaretRight size={20} aria-hidden="true" /></button>
          </div>
        </div>
        {end !== null && end > 0 && <p className="hint">On track to finish around {money(end, true)}{budget > 0 && `, ${money(Math.abs(budget - end), true)} ${end > budget ? 'over' : 'under'} budget`}.</p>}
        <PaceChart key={month} txs={data.txs} month={month} through={current ? +today.slice(8) : daysInMonth(month)} money={money} />
      </section>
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
      {notes.length > 0 && <ul className="notes span" aria-label="What stands out">{notes.map((i) => <InsightCard key={i.category} item={i} money={money} today={today} />)}</ul>}
    </div>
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
