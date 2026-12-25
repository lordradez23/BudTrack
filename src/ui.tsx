import { Bus, HeartPulse, House, type LucideIcon, Shapes, ShoppingBag, ShoppingBasket, Ticket, Utensils, Wallet, X } from 'lucide-react'
import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from 'react'
import { type Category, EXPENSE_CATEGORIES } from './budget'

export type Money = (cents: number) => string
export const moneyIn = (currency: string): Money => {
  const f = new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', trailingZeroDisplay: 'stripIfInteger' } as Intl.NumberFormatOptions)
  return (cents) => f.format(cents / 100)
}
export const symbolOf = (currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')!.value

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

const LOOK: Record<Category, [LucideIcon, number]> = {
  home: [House, 250], groceries: [ShoppingBasket, 145], eating: [Utensils, 50], transport: [Bus, 220],
  shopping: [ShoppingBag, 345], fun: [Ticket, 300], health: [HeartPulse, 20], other: [Shapes, 95], income: [Wallet, 165],
}
export const categoryName = (id: Category) => (id === 'income' ? 'Income' : EXPENSE_CATEGORIES.find((c) => c.id === id)!.name)
export function CategoryIcon({ id }: { id: Category }) {
  const [Icon, hue] = LOOK[id]
  return <span className="tile" style={{ '--h': hue } as CSSProperties} aria-hidden="true"><Icon size={20} /></span>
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

export function Bar({ value, max, mark, tone = '' }: { value: number; max: number; mark?: number; tone?: string }) {
  const fill = max > 0 ? Math.min(1, value / max) : value > 0 ? 1 : 0
  return (
    <div className={`bar ${tone}`} aria-hidden="true">
      <div className="bar-track"><div className="bar-fill" style={{ transform: `translateX(${(fill - 1) * 100}%)` }} /></div>
      {mark !== undefined && <i style={{ left: `${mark * 100}%` }} />}
    </div>
  )
}
