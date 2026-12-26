import { ArrowDownLeft, ArrowsLeftRight, Car, FilmSlate, FirstAid, ForkKnife, Handbag, HouseLine, type Icon, ShoppingCartSimple, SquaresFour, X } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { type Category, type Data, EXPENSE_CATEGORIES, type ExpenseCategory, isExpense, isIncome, parseDay, type Tx } from './budget'

export type Open = { kind: 'tx'; tx?: Tx; income?: boolean } | { kind: 'budget'; id: ExpenseCategory | 'total' } | { kind: 'plan'; id: string } | { kind: 'settings' } | { kind: 'account' } | null
export type Toast = { text: string; undo?: () => void }
export type View = { data: Data; today: string; money: Money; open: (o: Open) => void; commit: (d: Data) => boolean; notify: (t: Toast) => void }

export type Money = (cents: number, whole?: boolean) => string
export const moneyIn = (currency: string): Money => {
  const options = { style: 'currency', currency, currencyDisplay: 'narrowSymbol', trailingZeroDisplay: 'stripIfInteger' } as Intl.NumberFormatOptions
  const exact = new Intl.NumberFormat(undefined, options)
  const rounded = new Intl.NumberFormat(undefined, { ...options, maximumFractionDigits: 0 })
  return (cents, whole) => (whole ? rounded : exact).format(cents / 100)
}
export const symbolOf = (currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')!.value
export const monthName = (month: string, opts: Intl.DateTimeFormatOptions = { month: 'long' }) => parseDay(`${month}-01`).toLocaleDateString(undefined, opts)

// Stored amounts have two decimals, so three-decimal currencies are left out.
const CURRENCIES = ['USD', 'EUR', 'GBP', 'NGN', 'GHS', 'KES', 'ZAR', 'INR', 'CAD', 'AUD', 'JPY', 'CNY', 'BRL', 'MXN', 'AED', 'CHF', 'PHP', 'SGD']
export function CurrencySelect({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const names = new Intl.DisplayNames(undefined, { type: 'currency' })
  const list = CURRENCIES.includes(value) ? CURRENCIES : [value, ...CURRENCIES]
  return (
    <label className="field">
      <span>Currency</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {list.map((c) => <option key={c} value={c}>{names.of(c)} ({symbolOf(c)})</option>)}
      </select>
    </label>
  )
}

const ICONS: Record<Category, Icon> = {
  home: HouseLine, groceries: ShoppingCartSimple, eating: ForkKnife, transport: Car, shopping: Handbag,
  fun: FilmSlate, health: FirstAid, other: SquaresFour, income: ArrowDownLeft, transfer: ArrowsLeftRight,
}
export const categoryName = (id: Category) => (id === 'income' ? 'Income' : id === 'transfer' ? 'Own transfer' : EXPENSE_CATEGORIES.find((c) => c.id === id)!.name)
export function CategoryIcon({ id }: { id: Category }) {
  const Glyph = ICONS[id]
  return <span className="tile" aria-hidden="true"><Glyph size={20} /></span>
}

export function Row({ tx, money, open, showDate }: { tx: Tx; money: Money; open: View['open']; showDate?: boolean }) {
  const name = categoryName(tx.category)
  const sub = [tx.note && name, showDate && parseDay(tx.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')
  return (
    <li>
      <button className="row" onClick={() => open({ kind: 'tx', tx })}>
        <CategoryIcon id={tx.category} />
        <span className="row-text"><b>{tx.note || name}</b>{sub && <small>{sub}</small>}</span>
        <span className={`num ${isIncome(tx) ? 'plus' : isExpense(tx) ? '' : 'neutral'}`}>{isIncome(tx) ? '+' : ''}{money(tx.cents)}</span>
      </button>
    </li>
  )
}

/** Bottom sheet on phones, centred dialog on wide screens. Children close it through `close` so focus returns. */
export function Sheet({ title, onClosed, children }: { title: string; onClosed: () => void; children: (close: () => void) => ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const close = () => ref.current?.close()
  useEffect(() => {
    const dialog = ref.current!
    if (!dialog.open) dialog.showModal()
    // React drops the autofocus attribute, so showModal would land on the close button.
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onClose={onClosed} onClick={(e) => e.target === ref.current && close()}>
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}><X size={22} aria-hidden="true" /></button>
        </header>
        {children(close)}
      </div>
    </dialog>
  )
}

export function AmountField({ label, currency, value, onChange, error, autoFocus }: { label: string; currency: string; value: string; onChange: (v: string) => void; error?: string; autoFocus?: boolean }) {
  const id = useId()
  return (
    <div className="amount-field">
      <label htmlFor={id}>{label}</label>
      <div className="amount-box">
        <span aria-hidden="true">{symbolOf(currency)}</span>
        <input id={id} inputMode="decimal" autoComplete="off" placeholder="0" value={value} data-autofocus={autoFocus || undefined} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined} />
      </div>
      {error && <p className="error" id={`${id}-e`} role="alert">{error}</p>}
    </div>
  )
}

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
    </div>
  )
}

export function Bar({ value, max, mark, tone = '' }: { value: number; max: number; mark?: number; tone?: string }) {
  const fill = max > 0 ? Math.min(1, value / max) : value > 0 ? 1 : 0
  return (
    <div className={`bar ${tone}`} aria-hidden="true">
      <div className="bar-track"><div className="bar-fill" style={{ transform: `translateX(${(fill - 1) * 100}%)` }} /></div>
      {mark !== undefined && <i style={{ left: `${mark * 100}%` }} />}
    </div>
  )
}
