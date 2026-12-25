import { Bank, CheckCircle, UploadSimple } from '@phosphor-icons/react'
import { type DragEvent, useMemo, useRef, useState } from 'react'
import { type Cell, type Columns, type DateOrder, dateOrder, findColumns, groupKey, groupRows, parseCsv, readRows, withoutDuplicates } from './bank'
import { type Category, EXPENSE_CATEGORIES, parseDay, type Tx } from './budget'
import { getData } from './store'
import { CategoryIcon, categoryName, type View } from './ui'

const MAX_BYTES = 15_000_000
const MAX_ROWS = 20_000
const PICKS: Category[] = [...EXPENSE_CATEGORIES.map((c) => c.id), 'income', 'transfer']
const FIELDS: [keyof Columns, string][] = [['date', 'Date'], ['note', 'Description'], ['amount', 'Amount'], ['debit', 'Money out'], ['credit', 'Money in'], ['type', 'Debit or credit']]

async function readFile(file: File): Promise<Cell[][]> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 15 MB. Export a shorter period and add it in parts.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v)
  if (starts(0x25, 0x50, 0x44, 0x46)) throw new Error('PDF statements can’t be read reliably. Download the same statement as CSV or Excel from your bank.')
  if (starts(0xd0, 0xcf)) throw new Error('This is an old .xls file. Open it in Excel or Google Sheets and save it as .xlsx or CSV.')
  if (starts(0x50, 0x4b)) {
    const { default: readSheets } = await import('read-excel-file/browser')
    const sheets = await readSheets(file)
    const rows = (sheets.find((s) => findColumns(s.data as Cell[][])) ?? sheets[0])?.data as Cell[][] | undefined
    if (!rows?.length) throw new Error('That spreadsheet is empty.')
    return rows
  }
  try {
    return parseCsv(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return parseCsv(new TextDecoder('windows-1252').decode(bytes))
  }
}

type Sheet = { name: string; rows: Cell[][]; header: number; columns: Columns; order: DateOrder; unsureOrder: boolean; swapped: boolean }

export function Import({ data, money, commit, notify }: View) {
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<Record<string, Category>>({})
  const [all, setAll] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const load = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const rows = await readFile(file)
      if (rows.length > MAX_ROWS) throw new Error('That file has more than 20,000 rows. Export a shorter period and add it in parts.')
      const found = findColumns(rows)
      const header = found?.header ?? 0
      const columns = found?.columns ?? { date: -1, note: -1, amount: -1, debit: -1, credit: -1, type: -1 }
      const order = dateOrder(rows.slice(header + 1).map((r) => r[columns.date]))
      const hasSlashes = rows.slice(header + 1).some((r) => /^\d{1,2}[-/.]\d{1,2}[-/.]\d/.test(String(r[columns.date] ?? '')))
      setPicked({})
      setAll(false)
      setSheet({ name: file.name, rows, header, columns, order: order ?? 'dmy', unsureOrder: !order && hasSlashes, swapped: false })
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  const result = useMemo(() => {
    if (!sheet) return null
    const { rows, skipped } = readRows(sheet.rows, sheet.header, sheet.columns, sheet.order, sheet.swapped)
    const fresh = withoutDuplicates(rows, data.txs)
    const days = fresh.map((r) => r.date).sort()
    return { rows: fresh, skipped, known: rows.length - fresh.length, groups: groupRows(fresh, data.txs), from: days[0], to: days.at(-1)! }
  }, [sheet, data.txs])

  if (!sheet || !result)
    return (
      <>
        <header className="page-head"><div><h1>Add bank history</h1><p className="hint">See where a year of money went, and what to change.</p></div></header>
        <div className="columns">
          <section className="card drop" onDragOver={(e: DragEvent) => e.preventDefault()} onDrop={(e: DragEvent) => { e.preventDefault(); void load(e.dataTransfer.files[0]) }}>
            <Bank size={40} weight="light" aria-hidden="true" />
            <h2>Choose your bank statement</h2>
            <p className="hint">CSV or Excel (.xlsx), up to 15 MB</p>
            <button className="btn" disabled={busy} onClick={() => input.current!.click()}><UploadSimple size={20} aria-hidden="true" />{busy ? 'Reading…' : 'Choose file'}</button>
            <input ref={input} type="file" accept=".csv,.txt,.tsv,.xlsx,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void load(f) }} />
            {error && <p className="error" role="alert">{error}</p>}
          </section>
          <section className="card">
            <h2>Getting the file</h2>
            <ol className="steps">
              <li>Sign in to your bank’s website. Most apps only offer PDF.</li>
              <li>Open your account’s transactions or statements, and set the period to the last 12 months.</li>
              <li>Download or export as CSV or Excel, then choose that file here.</li>
            </ol>
            <p className="hint">The file is read on this device and never uploaded. Only the date, payee, amount and category of each entry are kept. Never share your bank password with any app.</p>
          </section>
        </div>
      </>
    )

  const headers = sheet.rows[sheet.header] ?? []
  const total = (out: boolean) => result.rows.filter((r) => r.out === out).reduce((a, r) => a + r.cents, 0)
  const day = (d: string) => parseDay(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
  const shown = all ? result.groups : result.groups.slice(0, 25)
  const unsure = result.groups.filter((g) => g.category === 'other').length

  const add = () => {
    const category = new Map(result.groups.map((g) => [g.key, picked[g.key] ?? g.category]))
    const added: Tx[] = result.rows.map((r) => ({ id: crypto.randomUUID(), date: r.date, cents: r.cents, note: r.note, category: category.get(groupKey(r))! }))
    if (!commit({ ...data, txs: [...data.txs, ...added] })) return
    const ids = new Set(added.map((t) => t.id))
    notify({ text: `${added.length} entries added`, undo: () => { const now = getData(); if (now) commit({ ...now, txs: now.txs.filter((t) => !ids.has(t.id)) }) } })
    location.hash = 'year'
  }

  return (
    <>
      <header className="page-head"><div><h1>Check and add</h1><p className="hint">{sheet.name}</p></div><button className="btn quiet small" onClick={() => setSheet(null)}>Change file</button></header>
      <div className="columns wide-left">
        <section className="card">
          <h2>What each one is</h2>
          {result.groups.length ? (
            <>
              <p className="hint">{unsure ? `${unsure === 1 ? 'One payee' : `${unsure} payees`} we couldn’t place ${unsure === 1 ? 'comes' : 'come'} first. ` : ''}Your choice applies to every entry from that payee, and BudTrack remembers it.</p>
              <ul className="rows">
                {shown.map((g) => (
                  <li key={g.key} className="row pick">
                    <CategoryIcon id={picked[g.key] ?? g.category} />
                    <span className="row-text"><b>{g.note}</b><small>{g.out ? '' : '+'}{money(g.cents)}{g.count > 1 && ` over ${g.count} entries`}</small></span>
                    <select aria-label={`Category for ${g.note}`} value={picked[g.key] ?? g.category} onChange={(e) => setPicked({ ...picked, [g.key]: e.target.value as Category })}>
                      {PICKS.map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
              {shown.length < result.groups.length && <button className="more" onClick={() => setAll(true)}>Show all {result.groups.length} payees</button>}
            </>
          ) : <p className="empty">{result.known ? 'Every entry in this file is already in BudTrack.' : 'No entries found yet. Match the columns to your file to continue.'}</p>}
        </section>
        <div className="stack sticky">
          <section className="card stack">
            <h2>Summary</h2>
            {result.rows.length > 0 && (
              <dl className="facts">
                <div><dt>Period</dt><dd>{day(result.from)} to {day(result.to)}</dd></div>
                <div><dt>Money in</dt><dd className="num">{money(total(false))}</dd></div>
                <div><dt>Money out</dt><dd className="num">{money(total(true))}</dd></div>
                {result.known > 0 && <div><dt>Already saved, left out</dt><dd className="num">{result.known}</dd></div>}
                {result.skipped > 0 && <div><dt>Rows without a date or amount</dt><dd className="num">{result.skipped}</dd></div>}
              </dl>
            )}
            <button className="btn" disabled={!result.rows.length} onClick={add}><CheckCircle size={20} aria-hidden="true" />Add {result.rows.length} entries</button>
            <p className="hint">Mark moves between your own accounts as “Own transfer” so they don’t count as spending.</p>
          </section>
          <details className="card" open={!result.rows.length || sheet.unsureOrder}>
            <summary>File columns</summary>
            <div className="stack">
              <label className="check"><input type="checkbox" checked={sheet.swapped} onChange={(e) => setSheet({ ...sheet, swapped: e.target.checked })} />Money in and out are the wrong way round</label>
              <label className="field"><span>Dates are written{sheet.unsureOrder && ' (please check)'}</span>
                <select value={sheet.order} onChange={(e) => setSheet({ ...sheet, order: e.target.value as DateOrder })}><option value="dmy">Day first, 31/12/2026</option><option value="mdy">Month first, 12/31/2026</option></select>
              </label>
              {FIELDS.map(([key, name]) => (
                <label key={key} className="field"><span>{name}</span>
                  <select value={sheet.columns[key]} onChange={(e) => setSheet({ ...sheet, columns: { ...sheet.columns, [key]: +e.target.value } })}>
                    <option value={-1}>Not in file</option>
                    {headers.map((h, i) => <option key={i} value={i}>{String(h || `Column ${i + 1}`).slice(0, 40)}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </details>
        </div>
      </div>
    </>
  )
}
