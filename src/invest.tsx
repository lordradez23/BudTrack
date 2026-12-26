import { BellRinging, BellSlash, CheckCircle, ChartLineUp } from '@phosphor-icons/react'
import { type FormEvent, useEffect, useState } from 'react'
import { type Data, monthOf, parseAmount, type Plan, planDone, PLATFORMS } from './budget'
import { useCloud } from './cloud'
import { type PushState, pushState, testPush, turnOffPush, turnOnPush } from './push'
import { getData } from './store'
import { AmountField, monthName, Sheet, type View } from './ui'

const dayText = (day: number) => (day === 31 ? 'the last day' : `day ${day}`)

export function PlanRow({ plan, data, today, money, commit, notify }: { plan: Plan } & Pick<View, 'data' | 'today' | 'money' | 'commit' | 'notify'>) {
  const markSent = () => {
    const id = crypto.randomUUID()
    if (!commit({ ...data, txs: [...data.txs, { id, category: 'transfer', cents: plan.cents, note: plan.name, date: today }] })) return
    notify({ text: `${plan.name} marked as sent`, undo: () => { const now = getData(); if (now) commit({ ...now, txs: now.txs.filter((t) => t.id !== id) }) } })
  }
  return (
    <li className="row">
      <span className="tile" aria-hidden="true"><ChartLineUp size={20} /></span>
      <span className="row-text"><b>{plan.name}</b><small>{money(plan.cents)} on {dayText(plan.day)}</small></span>
      <button className="btn quiet small" aria-label={`Mark ${plan.name} as sent this month`} onClick={markSent}>Mark sent</button>
    </li>
  )
}

export function Invest(view: View) {
  const { data, today, money, open } = view
  const month = monthOf(today)
  const done = data.plans.filter((p) => planDone(data.txs, p, month))
  const left = data.plans.filter((p) => !done.includes(p))
  const total = data.plans.reduce((a, p) => a + p.cents, 0)
  return (
    <>
      <header className="page-head"><h1>Investing</h1></header>
      <div className="columns wide-left">
        <section className="card">
          <h2>Monthly plan</h2>
          <p className="hint">{total ? `${money(total)} a month. ` : ''}Choose how much to send to each platform and when to be reminded.</p>
          <ul className="rows">
            {PLATFORMS.map(({ id, name }) => {
              const plan = data.plans.find((p) => p.id === id)
              return (
                <li key={id}>
                  <button className="row" onClick={() => open({ kind: 'plan', id })}>
                    <span className="tile" aria-hidden="true"><ChartLineUp size={20} /></span>
                    <span className="row-text"><b>{name}</b><small>{plan ? `On ${dayText(plan.day)}` : 'No reminder yet'}</small></span>
                    {plan ? <span className="num">{money(plan.cents)}</span> : <span className="link">Set up</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
        <div className="stack">
          <Reminders open={open} />
          {data.plans.length > 0 && (
            <section className="card">
              <h2>{monthName(month)}</h2>
              <p className="hint">{left.length ? 'Tap “Mark sent” once you have moved the money. It’s recorded as an own transfer, so it never counts as spending.' : 'All sent for this month. Well done.'}</p>
              <ul className="rows">
                {left.map((p) => <PlanRow key={p.id} plan={p} {...view} />)}
                {done.map((p) => <li key={p.id} className="row"><span className="tile" aria-hidden="true"><CheckCircle size={20} weight="fill" /></span><span className="row-text"><b>{p.name}</b><small>Sent this month</small></span></li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
      <p className="hint">BudTrack only reminds you. It never connects to these platforms or moves money.</p>
    </>
  )
}

function Reminders({ open }: Pick<View, 'open'>) {
  const { ready, user } = useCloud()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => { void pushState().then(setState) }, [user])
  const run = (job: () => Promise<string>) => async () => {
    setBusy(true)
    setMessage('')
    try {
      setMessage(await job())
    } catch (e) {
      setMessage((e as Error).message)
    }
    setState(await pushState())
    setBusy(false)
  }
  if (!ready || !state) return null
  const on = user && state === 'on'
  const Icon = on ? BellRinging : BellSlash
  return (
    <section className="card stack">
      <h2><Icon size={22} aria-hidden="true" />{on ? 'Reminders are on' : 'Reminders are off'}</h2>
      {state === 'unsupported' ? <p>This browser can’t show reminders. On Android, open BudTrack in Chrome. On iPhone, add it to your home screen first.</p>
        : state === 'blocked' ? <p>Notifications are blocked for BudTrack. Allow them in your phone’s settings under Apps, or in your browser’s site settings, then come back.</p>
        : !user ? <><p>Sign in so reminders can reach this phone even when BudTrack is closed.</p><button className="btn" onClick={() => open({ kind: 'account' })}>Sign in</button></>
        : !on ? <><p>Get a notification around 9am on each day you choose, even when BudTrack is closed.</p><button className="btn" disabled={busy} onClick={run(async () => ((await turnOnPush()) === 'on' ? '' : 'Notifications weren’t allowed, so reminders stay off.'))}>{busy ? 'One moment…' : 'Turn on reminders'}</button></>
        : <>
            <p>You’ll be notified here around 9am on each day you chose, unless you already marked it as sent.</p>
            <div className="button-grid">
              <button className="btn quiet" disabled={busy} onClick={run(async () => ((await testPush()) ? 'Test sent. It should appear in a few seconds.' : 'No device could be reached. Turn reminders off and on again.'))}>Send a test</button>
              <button className="btn quiet" disabled={busy} onClick={run(async () => { await turnOffPush(); return '' })}>Turn off</button>
            </div>
          </>}
      <p className="hint" role="status">{message}</p>
    </section>
  )
}

export function PlanSheet({ data, id, onSave, onClosed }: { data: Data; id: string; onSave: (d: Data) => boolean; onClosed: () => void }) {
  const plan = data.plans.find((p) => p.id === id)
  const name = PLATFORMS.find((p) => p.id === id)!.name
  const [amount, setAmount] = useState(plan ? String(plan.cents / 100) : '')
  const [day, setDay] = useState(plan?.day ?? 1)
  const [error, setError] = useState('')
  const others = data.plans.filter((p) => p.id !== id)
  const submit = (e: FormEvent, close: () => void) => {
    e.preventDefault()
    const cents = parseAmount(amount)
    if (!cents) return setError('Enter an amount above zero, like 5000')
    if (onSave({ ...data, plans: [...others, { id, name, cents, day }] })) close()
  }
  return (
    <Sheet title={name} onClosed={onClosed}>
      {(close) => (
        <form className="stack" noValidate onSubmit={(e) => submit(e, close)}>
          <AmountField label="Amount each month" currency={data.currency} value={amount} onChange={(v) => { setAmount(v); setError('') }} error={error} autoFocus />
          <label className="field"><span>Remind me on</span>
            <select value={day} onChange={(e) => setDay(+e.target.value)}>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d === 31 ? 'Last day of the month' : `Day ${d}`}</option>)}
            </select>
          </label>
          <div className="actions">
            {plan && <button type="button" className="btn quiet danger" onClick={() => { if (onSave({ ...data, plans: others })) close() }}>Remove</button>}
            <button className="btn">Save</button>
          </div>
        </form>
      )}
    </Sheet>
  )
}
