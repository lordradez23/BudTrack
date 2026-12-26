import { Bank, CloudCheck, CloudSlash, Coins, DeviceMobile, DownloadSimple, SignOut, Trash, UploadSimple, UserCircle, Wallet } from '@phosphor-icons/react'
import { type FormEvent, type ReactNode, useRef, useState } from 'react'
import { budgetTotal, cashSummary, type Category, type Data, EXPENSE_CATEGORIES, type ExpenseCategory, guessCategory, isExpense, isoDay, parseAmount, readData, splitBudget, startCash, type Tx } from './budget'
import { deleteEverything, endRecovery, signOut, supabase, syncNow, useCloud } from './cloud'
import { installApp, save, useCanInstall, useSync } from './store'
import { AmountField, CategoryIcon, categoryName, CurrencySelect, Segments, Sheet } from './ui'

const AMOUNT_ERROR = 'Enter an amount above zero, like 12.50'
const asText = (cents: number) => (cents / 100).toFixed(cents % 100 ? 2 : 0)

type TxSheetProps = { data: Data; tx?: Tx; income?: boolean; onSave: (tx: Tx) => boolean; onDelete: (tx: Tx) => void; onClosed: () => void }
export function TxSheet({ data, tx, income, onSave, onDelete, onClosed }: TxSheetProps) {
  const [kind, setKind] = useState<'expense' | 'income' | 'transfer'>(tx && (tx.category === 'income' || tx.category === 'transfer') ? tx.category : income ? 'income' : 'expense')
  const [amount, setAmount] = useState(tx ? asText(tx.cents) : '')
  const [note, setNote] = useState(tx?.note ?? '')
  const [date, setDate] = useState(tx?.date ?? isoDay(new Date()))
  const [picked, setPicked] = useState<ExpenseCategory | null>(tx && isExpense(tx) ? tx.category : null)
  const [error, setError] = useState('')
  const guess = picked ? null : guessCategory(note, data.txs)
  const category: Category = kind !== 'expense' ? kind : (picked ?? guess ?? 'other')

  const submit = (e: FormEvent, close: () => void) => {
    e.preventDefault()
    const cents = parseAmount(amount)
    if (!cents) return setError(AMOUNT_ERROR)
    if (onSave({ id: tx?.id ?? crypto.randomUUID(), category, cents, note: note.trim(), date })) close()
  }

  return (
    <Sheet title={tx ? 'Edit entry' : 'New entry'} onClosed={onClosed}>
      {(close) => (
        <form className="stack" noValidate onSubmit={(e) => submit(e, close)}>
          <Segments label="Type" value={kind} onChange={setKind} options={[['expense', 'Expense'], ['income', 'Income'], ['transfer', 'Transfer']]} />
          {kind === 'transfer' && <p className="hint">Money moved between your own accounts. It doesn’t count as spending or income.</p>}
          <AmountField label="Amount" currency={data.currency} value={amount} onChange={(v) => { setAmount(v); setError('') }} error={error} autoFocus={!tx} />
          <label className="field">
            <span>{kind === 'income' ? 'Where from?' : 'What was it?'}</span>
            <input value={note} maxLength={80} placeholder={kind === 'income' ? 'Salary' : kind === 'transfer' ? 'To savings' : 'Lunch with Sam'} onChange={(e) => setNote(e.target.value)} />
          </label>
          {kind === 'expense' && (
            <fieldset className="chips">
              <legend>Category{guess && <em> (suggested)</em>}</legend>
              {EXPENSE_CATEGORIES.map((c) => (
                <label key={c.id} className="chip">
                  <input type="radio" name="category" checked={category === c.id} onChange={() => setPicked(c.id)} onClick={() => setPicked(c.id)} />
                  <CategoryIcon id={c.id} />{c.name}
                </label>
              ))}
            </fieldset>
          )}
          <label className="field">
            <span>Date</span>
            <input type="date" required value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          <div className="actions">
            {tx && <button type="button" className="btn quiet danger" onClick={() => { onDelete(tx); close() }}><Trash size={18} aria-hidden="true" />Delete</button>}
            <button className="btn">{tx ? 'Save changes' : `Add ${kind}`}</button>
          </div>
        </form>
      )}
    </Sheet>
  )
}

/** Chooses between a fixed monthly budget and spending from money as it arrives. `data` is null during first setup. */
export function MoneyForm({ data, currency, save, onSaved, children }: { data: Data | null; currency: string; save: (d: Data) => boolean; onSaved?: () => void; children?: ReactNode }) {
  const today = isoDay(new Date())
  const total = data ? budgetTotal(data.budgets) : 0
  const have = data?.cash ? cashSummary(data.txs, data.plans, data.cash, today).have : 0
  const [mode, setMode] = useState<'cash' | 'month'>(!data || data.cash ? 'cash' : 'month')
  const [inHand, setInHand] = useState(have > 0 ? asText(have) : '')
  const [monthly, setMonthly] = useState(total ? asText(total) : '')
  const [days, setDays] = useState(data?.cash?.days ?? 7)
  const [error, setError] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const base = data ?? { txs: [], budgets: {}, currency, plans: [], cash: null }
    if (mode === 'month') {
      const cents = parseAmount(monthly)
      if (!cents) return setError('Type what you plan to spend in a month, like 200000')
      if (save({ ...base, budgets: splitBudget(cents, base.budgets), cash: null })) onSaved?.()
      return
    }
    // Nothing in hand yet is a normal start.
    const cents = /^[0.,\s]*$/.test(inHand) ? 0 : parseAmount(inHand)
    if (cents === null) return setError('Type a number, like 50000')
    if (save({ ...base, cash: startCash(base.txs, cents, days, today) })) onSaved?.()
  }
  return (
    <form className="stack" noValidate onSubmit={submit}>
      <Segments label="How does your money come in?" value={mode} onChange={(m) => { setMode(m); setError('') }} options={[['cash', 'As it comes in'], ['month', 'Monthly budget']]} />
      {mode === 'cash' ? (
        <>
          <p className="hint">For weekly or irregular income. Add money whenever it arrives, and BudTrack spreads what you really have.</p>
          <AmountField label="Money you have now" currency={currency} value={inHand} onChange={(v) => { setInHand(v); setError('') }} error={error} />
          <label className="field"><span>Make it last</span>
            <select value={days} onChange={(e) => setDays(+e.target.value)}>
              <option value={7}>1 week</option><option value={14}>2 weeks</option><option value={30}>1 month</option>
            </select>
          </label>
        </>
      ) : (
        <>
          <p className="hint">For a steady income. BudTrack shares one amount across the month{total > 0 && ', and your category limits scale to match'}.</p>
          <AmountField label="Monthly budget" currency={currency} value={monthly} onChange={(v) => { setMonthly(v); setError('') }} error={error} />
        </>
      )}
      {children}
    </form>
  )
}

export function BudgetSheet({ data, id, onSave, onClosed }: { data: Data; id: ExpenseCategory | 'total'; onSave: (d: Data) => boolean; onClosed: () => void }) {
  const now = id === 'total' ? 0 : (data.budgets[id] ?? 0)
  const [amount, setAmount] = useState(now ? asText(now) : '')
  const [error, setError] = useState('')
  if (id === 'total')
    return (
      <Sheet title="Your money" onClosed={onClosed}>
        {(close) => <MoneyForm data={data} currency={data.currency} save={onSave} onSaved={close}><div className="actions"><button className="btn">Save</button></div></MoneyForm>}
      </Sheet>
    )
  const submit = (e: FormEvent, close: () => void) => {
    e.preventDefault()
    const cents = /^0*$/.test(amount.trim()) ? 0 : parseAmount(amount)
    if (cents === null) return setError(AMOUNT_ERROR)
    if (onSave({ ...data, budgets: { ...data.budgets, [id]: cents } })) close()
  }
  return (
    <Sheet title={categoryName(id)} onClosed={onClosed}>
      {(close) => (
        <form className="stack" noValidate onSubmit={(e) => submit(e, close)}>
          <AmountField label="Limit each month" currency={data.currency} value={amount} onChange={(v) => { setAmount(v); setError('') }} error={error} autoFocus />
          <p className="hint">Leave it empty for no limit.</p>
          <div className="actions"><button className="btn">Save limit</button></div>
        </form>
      )}
    </Sheet>
  )
}

export function RestoreButton({ current }: { current: Data | null }) {
  const input = useRef<HTMLInputElement>(null)
  const restore = async (file: File) => {
    let next: Data
    try {
      next = readData(JSON.parse(await file.text()))
    } catch (e) {
      return alert(e instanceof SyntaxError ? 'Not a BudTrack file' : (e as Error).message)
    }
    if (current && !confirm(`Replace the ${current.txs.length} entries on this device with the ${next.txs.length} in this backup?`)) return
    if (!save(next)) alert('No room to save on this device')
  }
  return (
    <>
      <button type="button" className="btn quiet" onClick={() => input.current!.click()}><UploadSimple size={18} aria-hidden="true" />Restore a backup</button>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f) }} />
    </>
  )
}

function SyncLine() {
  const cloud = useCloud()
  const waiting = Object.keys(useSync().pending).length
  const text =
    cloud.state === 'syncing' ? 'Saving…'
    : cloud.state === 'offline' ? `Offline. ${waiting || 'No'} changes waiting to be saved.`
    : cloud.state === 'error' ? `Couldn’t save to your account: ${cloud.error}`
    : 'Everything is saved to your account.'
  const Icon = cloud.state === 'offline' || cloud.state === 'error' ? CloudSlash : CloudCheck
  return (
    <p className="sync" role="status">
      <Icon size={22} aria-hidden="true" /><span><b>{cloud.email}</b><small>{text}</small></span>
      {cloud.state === 'error' && <button type="button" className="btn quiet small" onClick={() => void syncNow()}>Try again</button>}
    </p>
  )
}

export function SettingsSheet({ data, onSave, onAccount, onMoney, onClosed }: { data: Data; onSave: (d: Data) => boolean; onAccount: () => void; onMoney: () => void; onClosed: () => void }) {
  const canInstall = useCanInstall()
  const installed = matchMedia('(display-mode: standalone)').matches
  const [busy, setBusy] = useState(false)
  const { user } = useCloud()
  const backup = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    Object.assign(document.createElement('a'), { href: url, download: `budtrack-${isoDay(new Date())}.json` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const erase = async (close: () => void) => {
    if (!confirm(`Delete all ${data.txs.length} entries and your budgets${user ? ' from your account and every device' : ''}? This cannot be undone.`)) return
    setBusy(true)
    try {
      await deleteEverything()
      close()
    } catch (e) {
      alert(`Nothing was deleted from this device. ${(e as Error).message}`)
      setBusy(false)
    }
  }
  return (
    <Sheet title="Settings" onClosed={onClosed}>
      {(close) => (
        <div className="stack">
          {user ? <SyncLine /> : <button type="button" className="btn" onClick={() => { close(); setTimeout(onAccount) }}><UserCircle size={20} aria-hidden="true" />Sign in to save online</button>}
          <CurrencySelect value={data.currency} onChange={(currency) => onSave({ ...data, currency })} />
          <p className="hint">Changes the symbol only. Amounts are not converted.</p>
          <div className="button-grid">
            <button type="button" className="btn quiet" onClick={() => { close(); setTimeout(onMoney) }}><Wallet size={20} aria-hidden="true" />How money comes in</button>
            <a className="btn quiet" href="#invest" onClick={close}><Coins size={20} aria-hidden="true" />Investment reminders</a>
            <a className="btn quiet" href="#import" onClick={close}><Bank size={20} aria-hidden="true" />Add bank history</a>
            <button type="button" className="btn quiet" onClick={backup}><DownloadSimple size={20} aria-hidden="true" />Save a backup</button>
            <RestoreButton current={data} />
            {!installed && <button type="button" className="btn quiet" onClick={() => canInstall ? installApp() : alert('In Chrome, open the ⋮ menu and choose “Add to Home screen”, then “Install”. On iPhone, use Share, then “Add to Home Screen”. If BudTrack is already installed, open it from your home screen.')}><DeviceMobile size={20} aria-hidden="true" />Install app</button>}
            {user && <button type="button" className="btn quiet" onClick={async () => { if (await signOut()) close() }}><SignOut size={20} aria-hidden="true" />Sign out</button>}
            <button type="button" className="btn quiet danger" disabled={busy} onClick={() => void erase(close)}><Trash size={20} aria-hidden="true" />{busy ? 'Deleting…' : 'Delete everything'}</button>
          </div>
          <p className="hint">{user ? 'Signing out removes your entries from this device. They stay in your account.' : 'Without an account, your entries live only in this browser and clearing its data removes them.'}</p>
        </div>
      )}
    </Sheet>
  )
}

export function AccountSheet({ onClosed }: { onClosed: () => void }) {
  const { recovery } = useCloud()
  const [mode, setMode] = useState<'in' | 'up' | 'forgot' | 'new'>(recovery ? 'new' : 'in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  const go = (m: typeof mode) => { setMode(m); setError(''); setDone('') }
  const words = {
    in: ['Sign in', 'Sign in'], up: ['Create your account', 'Create account'], forgot: ['Reset your password', 'Email me a link'], new: ['Choose a new password', 'Save password'],
  }[mode]

  const submit = async (e: FormEvent, close: () => void) => {
    e.preventDefault()
    if (mode !== 'new' && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter your email address')
    if (mode !== 'forgot' && password.length < (mode === 'in' ? 1 : 8)) return setError(mode === 'in' ? 'Enter your password' : 'Use at least 8 characters')
    setBusy(true)
    setError('')
    const redirect = location.origin
    const address = email.trim()
    const { data, error } =
      mode === 'in' ? await supabase.auth.signInWithPassword({ email: address, password })
      : mode === 'up' ? await supabase.auth.signUp({ email: address, password, options: { emailRedirectTo: redirect } })
      : mode === 'new' ? await supabase.auth.updateUser({ password })
      : await supabase.auth.resetPasswordForEmail(address, { redirectTo: redirect })
    setBusy(false)
    if (error) return setError(error.message === 'Invalid login credentials' ? 'That email and password don’t match an account' : error.message === 'Failed to fetch' ? 'You seem to be offline. Try again when connected.' : error.message)
    if (mode === 'forgot') return setDone('If that email has an account, a link is on its way.')
    if (mode === 'up' && !(data && 'session' in data && data.session)) return setDone(`We sent a link to ${address}. Open it to confirm your email, then sign in here.`)
    if (mode === 'new') endRecovery()
    close()
  }

  return (
    <Sheet title={words[0]} onClosed={() => { endRecovery(); onClosed() }}>
      {(close) => done ? (
        <div className="stack"><p role="status">{done}</p><button type="button" className="btn" onClick={() => go('in')}>Go to sign in</button></div>
      ) : (
        <form className="stack" noValidate onSubmit={(e) => void submit(e, close)}>
          {mode === 'up' && <p className="hint">Your entries are saved to your account and follow you to any device.</p>}
          {mode !== 'new' && <label className="field"><span>Email</span><input type="email" autoComplete="email" data-autofocus value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} /></label>}
          {mode !== 'forgot' && <label className="field"><span>Password{mode !== 'in' && ' (at least 8 characters)'}</span><input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} /></label>}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn" disabled={busy}>{busy ? 'One moment…' : words[1]}</button>
          {mode !== 'new' && (
            <div className="links">
              <button type="button" className="link" onClick={() => go(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'Create an account' : 'I have an account'}</button>
              {mode === 'in' && <button type="button" className="link" onClick={() => go('forgot')}>Forgot password</button>}
            </div>
          )}
        </form>
      )}
    </Sheet>
  )
}
