import { Bank, ChartDonut, Coins, ChartLineUp, HouseSimple, ListBullets, Plus } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { type Data, isoDay, type Tx } from './budget'
import { useCloud } from './cloud'
import { Import } from './importer'
import { Insights } from './insights'
import { Invest, PlanSheet } from './invest'
import { Activity, Budgets, Home } from './pages'
import { AccountSheet, BudgetSheet, RestoreButton, SettingsSheet, MoneyForm, TxSheet } from './sheets'
import { getData, save, useData } from './store'
import { CurrencySelect, moneyIn, type Open, type Toast, type View } from './ui'

const TABS = [
  { id: 'home', name: 'Home', Icon: HouseSimple },
  { id: 'activity', name: 'Activity', Icon: ListBullets },
  { id: 'budgets', name: 'Budgets', Icon: ChartDonut },
  { id: 'insights', name: 'Insights', Icon: ChartLineUp },
] as const
const PAGES = { home: Home, activity: Activity, budgets: Budgets, insights: Insights, year: Insights, import: Import, invest: Invest }
type Page = keyof typeof PAGES
const currentPage = (): Page => { const id = location.hash.slice(1); return Object.hasOwn(PAGES, id) ? (id as Page) : 'home' }

export function App() {
  const data = useData()
  const cloud = useCloud()
  const [page, setPage] = useState(currentPage)
  const [open, setOpen] = useState<Open>(() => (location.hash === '#add' ? { kind: 'tx' } : null))
  const [toast, setToast] = useState<Toast | null>(null)
  const [today, setToday] = useState(() => isoDay(new Date()))

  useEffect(() => {
    const onHash = () => { setPage(currentPage()); scrollTo(0, 0) }
    const onWake = () => setToday(isoDay(new Date()))
    // A tapped reminder asks an already open window to show the Investing page.
    const onReminder = (e: MessageEvent) => { if (e.data === 'invest') location.hash = 'invest' }
    navigator.serviceWorker?.addEventListener('message', onReminder)
    addEventListener('hashchange', onHash)
    document.addEventListener('visibilitychange', onWake)
    const timer = setInterval(onWake, 60_000)
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onReminder)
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
  const closed = () => setOpen(null)
  const account = (open?.kind === 'account' || cloud.recovery) && <AccountSheet onClosed={closed} />
  if (!data) return <><Welcome commit={commit} signIn={() => setOpen({ kind: 'account' })} />{account}</>

  const put = (tx: Tx) => commit({ ...data, txs: data.txs.some((t) => t.id === tx.id) ? data.txs.map((t) => (t.id === tx.id ? tx : t)) : [...data.txs, tx] })
  const remove = (tx: Tx) => {
    if (!commit({ ...data, txs: data.txs.filter((t) => t.id !== tx.id) })) return
    setToast({ text: 'Entry deleted', undo: () => { const now = getData(); if (now) commit({ ...now, txs: [...now.txs, { ...tx }] }) } })
  }
  const view: View = { data, today, money: moneyIn(data.currency), open: setOpen, commit, notify: setToast }
  const PageView = PAGES[page]
  const tab = page === 'year' ? 'insights' : page
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <a className="brand" href="#home" aria-hidden="true" tabIndex={-1}><img src="/logo.svg" alt="" width="36" height="36" /><b>BudTrack</b></a>
        {TABS.map(({ id, name, Icon }) => (
          <a key={id} href={`#${id}`} aria-current={tab === id ? 'page' : undefined} className={`tab nav-${id}`}><Icon size={24} weight={tab === id ? 'fill' : 'regular'} aria-hidden="true" /><span>{name}</span></a>
        ))}
        <a href="#import" aria-current={page === 'import' ? 'page' : undefined} className="tab nav-import"><Bank size={24} weight={page === 'import' ? 'fill' : 'regular'} aria-hidden="true" /><span>Bank history</span></a>
        <a href="#invest" aria-current={page === 'invest' ? 'page' : undefined} className="tab nav-import"><Coins size={24} weight={page === 'invest' ? 'fill' : 'regular'} aria-hidden="true" /><span>Investing</span></a>
        <button className="nav-add" onClick={() => setOpen({ kind: 'tx' })} aria-label="Add entry"><Plus size={24} weight="bold" aria-hidden="true" /><span>Add entry</span></button>
      </nav>
      <main key={page === 'year' ? 'insights' : page} className={`page page-${page}`}><PageView {...view} /></main>
      {open?.kind === 'tx' && <TxSheet data={data} tx={open.tx} income={open.income} onSave={put} onDelete={remove} onClosed={closed} />}
      {open?.kind === 'budget' && <BudgetSheet data={data} id={open.id} onSave={commit} onClosed={closed} />}
      {open?.kind === 'plan' && <PlanSheet data={data} id={open.id} onSave={commit} onClosed={closed} />}
      {open?.kind === 'settings' && <SettingsSheet data={data} onSave={commit} onAccount={() => setOpen({ kind: 'account' })} onMoney={() => setOpen({ kind: 'budget', id: 'total' })} onClosed={closed} />}
      {account}
      <div className="toast-area" role="status">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            {toast.undo && <button onClick={() => { toast.undo!(); setToast(null) }}>Undo</button>}
          </div>
        )}
      </div>
    </div>
  )
}

function Welcome({ commit, signIn }: { commit: (d: Data) => boolean; signIn: () => void }) {
  const cloud = useCloud()
  const [currency, setCurrency] = useState('USD')
  if (cloud.user && cloud.state === 'syncing') return <main className="welcome"><p role="status">Getting your entries…</p></main>
  return (
    <main className="welcome">
      <div className="stack">
        <img src="/logo.svg" alt="" width="64" height="64" />
        <h1>Know what’s safe to spend today</h1>
        <p>BudTrack holds back your bills and tells you how much is left each day, whether you’re paid monthly, weekly or whenever.</p>
      </div>
      <div className="card">
        <MoneyForm data={null} currency={currency} save={commit} onSaved={() => void navigator.storage?.persist?.()}>
        <CurrencySelect value={currency} onChange={setCurrency} />
        <button className="btn">Start tracking</button>
        {!cloud.user && <button type="button" className="btn quiet" onClick={signIn}>Sign in or create an account</button>}
        <RestoreButton current={null} />
        {cloud.state === 'error' && <p className="error" role="alert">Couldn’t load your account: {cloud.error}</p>}
        </MoneyForm>
      </div>
    </main>
  )
}
