import { Download, Share, Trash2, Upload } from 'lucide-react'
import { type FormEvent, useRef, useState } from 'react'
import { budgetTotal, type Category, type Data, EXPENSE_CATEGORIES, type ExpenseCategory, guessCategory, isoDay, parseAmount, readData, splitBudget, type Tx } from './budget'
import { install, save } from './store'
import { AmountField, CategoryIcon, categoryName, CurrencySelect, Sheet } from './ui'

const AMOUNT_ERROR = 'Enter an amount above zero, like 12.50'
const asText = (cents: number) => (cents / 100).toFixed(cents % 100 ? 2 : 0)

type TxSheetProps = { data: Data; tx?: Tx; onSave: (tx: Tx) => boolean; onDelete: (tx: Tx) => void; onClosed: () => void }
export function TxSheet({ data, tx, onSave, onDelete, onClosed }: TxSheetProps) {
  const [income, setIncome] = useState(tx?.category === 'income')
  const [amount, setAmount] = useState(tx ? asText(tx.cents) : '')
  const [note, setNote] = useState(tx?.note ?? '')
  const [date, setDate] = useState(tx?.date ?? isoDay(new Date()))
  const [picked, setPicked] = useState<ExpenseCategory | null>(tx && tx.category !== 'income' ? tx.category : null)
  const [error, setError] = useState('')
  const guess = picked ? null : guessCategory(note, data.txs)
  const category: Category = income ? 'income' : (picked ?? guess ?? 'other')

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
          <div className="segments" role="group" aria-label="Type">
            <button type="button" aria-pressed={!income} onClick={() => setIncome(false)}>Expense</button>
            <button type="button" aria-pressed={income} onClick={() => setIncome(true)}>Income</button>
          </div>
          <AmountField label="Amount" currency={data.currency} value={amount} onChange={(v) => { setAmount(v); setError('') }} error={error} autoFocus={!tx} />
          <label className="field">
            <span>{income ? 'Where from?' : 'What was it?'}</span>
            <input value={note} maxLength={80} placeholder={income ? 'Salary' : 'Lunch with Sam'} onChange={(e) => setNote(e.target.value)} />
          </label>
          {!income && (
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
            {tx && <button type="button" className="btn quiet danger" onClick={() => { onDelete(tx); close() }}><Trash2 size={18} aria-hidden="true" />Delete</button>}
            <button className="btn">{tx ? 'Save changes' : income ? 'Add income' : 'Add expense'}</button>
          </div>
        </form>
      )}
    </Sheet>
  )
}

export function BudgetSheet({ data, id, onSave, onClosed }: { data: Data; id: ExpenseCategory | 'total'; onSave: (d: Data) => boolean; onClosed: () => void }) {
  const now = id === 'total' ? budgetTotal(data.budgets) : (data.budgets[id] ?? 0)
  const [amount, setAmount] = useState(now ? asText(now) : '')
  const [error, setError] = useState('')
  const submit = (e: FormEvent, close: () => void) => {
    e.preventDefault()
    const zero = id !== 'total' && /^0*$/.test(amount.trim())
    const cents = zero ? 0 : parseAmount(amount)
    if (cents === null) return setError(AMOUNT_ERROR)
    const budgets = id === 'total' ? splitBudget(cents, data.budgets) : { ...data.budgets, [id]: cents }
    if (onSave({ ...data, budgets })) close()
  }
  return (
    <Sheet title={id === 'total' ? 'Monthly budget' : categoryName(id)} onClosed={onClosed}>
      {(close) => (
        <form className="stack" noValidate onSubmit={(e) => submit(e, close)}>
          <AmountField label="Limit each month" currency={data.currency} value={amount} onChange={(v) => { setAmount(v); setError('') }} error={error} autoFocus />
          <p className="hint">{id === 'total' ? 'Your category limits scale to match, keeping their proportions.' : 'Leave it empty for no limit.'}</p>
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
      <button type="button" className="btn quiet" onClick={() => input.current!.click()}><Upload size={18} aria-hidden="true" />Restore a backup</button>
      <input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void restore(f) }} />
    </>
  )
}

export function SettingsSheet({ data, onSave, onClosed }: { data: Data; onSave: (d: Data) => boolean; onClosed: () => void }) {
  const [canInstall, setCanInstall] = useState(!!install.event)
  const backup = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `budtrack-${isoDay(new Date())}.json` })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <Sheet title="Settings" onClosed={onClosed}>
      {(close) => (
        <div className="stack">
          <CurrencySelect value={data.currency} onChange={(currency) => onSave({ ...data, currency })} />
          <p className="hint">Changes the symbol only. Amounts are not converted.</p>
          {canInstall && <button type="button" className="btn" onClick={() => { void install.event?.prompt(); install.event = null; setCanInstall(false) }}><Share size={18} aria-hidden="true" />Install app</button>}
          <button type="button" className="btn quiet" onClick={backup}><Download size={18} aria-hidden="true" />Save a backup</button>
          <RestoreButton current={data} />
          <p className="hint">Your entries live only on this device. Clearing browser data removes them, so save a backup now and then.</p>
          <button type="button" className="btn quiet danger" onClick={() => {
            if (confirm(`Delete all ${data.txs.length} entries and your budgets? This cannot be undone.`)) { close(); save(null) }
          }}><Trash2 size={18} aria-hidden="true" />Delete everything</button>
        </div>
      )}
    </Sheet>
  )
}
