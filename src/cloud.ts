import { createClient } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { type Category, type Data, readCash, readData, readPlans, type Tx } from './budget'
import type { Database, Tables } from './database.types'
import { refreshPush, turnOffPush } from './push'
import { getData, getSync, nextEdit, onSaved, wipe, write } from './store'

// Both values are public by design: row-level security decides what a signed-in person can reach.
export const supabase = createClient<Database>('https://zoylzivsfdszwweospjz.supabase.co', 'sb_publishable_TdMxGmgWOVRI2cL8vQAaGg_BfQbBQZk')

type Row = Omit<Tables<'transactions'>, 'user_id'>
type Cloud = { ready: boolean; user: string | null; email: string; recovery: boolean; state: 'idle' | 'syncing' | 'offline' | 'error'; error: string }
let cloud: Cloud = { ready: false, user: null, email: '', recovery: false, state: 'idle', error: '' }
const listeners = new Set<() => void>()
const set = (patch: Partial<Cloud>) => {
  cloud = { ...cloud, ...patch }
  listeners.forEach((l) => l())
}
export const useCloud = () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => cloud)
export const endRecovery = () => set({ recovery: false })

const must = <T,>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new Error(error.message)
  return data
}

let running: Promise<void> | null = null
let again = false
/** One sync at a time; a request made meanwhile runs right after. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = run().finally(() => {
    running = null
    if (again) {
      again = false
      void syncNow()
    }
  })
  return running
}

async function run() {
  const user = cloud.user
  if (!user || getSync().user !== user) return
  if (!navigator.onLine) return set({ state: 'offline' })
  set({ state: 'syncing', error: '' })
  try {
    await exchange(user)
    set({ state: 'idle' })
  } catch (e) {
    if (cloud.user === user) set({ state: navigator.onLine ? 'error' : 'offline', error: (e as Error).message })
  }
}

async function exchange(user: string) {
  const stillHere = () => {
    if (getSync().user !== user || cloud.user !== user) throw new Error('Signed out')
  }
  const store = (data: Data | null, sync: ReturnType<typeof getSync>) => {
    if (!write(data, sync)) throw new Error('No room to save on this device')
  }

  const remote = must(await supabase.from('settings').select('budgets,currency,plans,cash,reset_at').maybeSingle())
  stillHere()
  let sync = getSync()
  if (!sync.linked) store(getData(), { ...sync, linked: true, reset: remote?.reset_at ?? null, settings: !remote && !!getData() })
  else if (remote && remote.reset_at !== sync.reset) {
    // Everything was deleted from another device: keep only what was added here since.
    const data = getData()
    store(data && { ...data, txs: data.txs.filter((t) => t.id in sync.pending) }, { ...sync, reset: remote.reset_at, cursor: null })
  }

  const sending = Object.entries(getSync().pending)
  for (let i = 0; i < sending.length; i += 500) {
    const part = sending.slice(i, i + 500)
    const byId = new Map(getData()?.txs.map((t) => [t.id, t]))
    const rows = part.map(([id]) => {
      const t = byId.get(id)
      // A deleted entry leaves only its id behind.
      return t ? { ...t, user_id: user, deleted: false } : { id, user_id: user, category: 'other', cents: 1, note: '', date: '2000-01-01', deleted: true }
    })
    must(await supabase.from('transactions').upsert(rows, { onConflict: 'user_id,id' }))
    stillHere()
    sync = getSync()
    const pending = { ...sync.pending }
    for (const [id, n] of part) if (pending[id] === n) delete pending[id]
    store(getData(), { ...sync, pending })
  }

  const mine = getData()
  let uploaded = false // `remote` was read before the upload, so taking settings from it would undo them.
  if (getSync().settings && mine) {
    must(await supabase.from('settings').upsert({ user_id: user, budgets: mine.budgets, currency: mine.currency, plans: mine.plans, cash: mine.cash }))
    stillHere()
    uploaded = true
    const now = getData()
    if (now?.budgets === mine.budgets && now?.currency === mine.currency && now?.plans === mine.plans && now?.cash === mine.cash) store(now, { ...getSync(), settings: false })
  }

  // A minute of overlap picks up writes that were still being committed during the last pull.
  const { cursor } = getSync()
  const since = cursor ? new Date(Date.parse(cursor) - 60_000).toISOString() : null
  const pulled: Row[] = []
  for (let from = 0; ; from += 1000) {
    let query = supabase.from('transactions').select('id,category,cents,note,date,deleted,updated_at').order('updated_at').order('id').range(from, from + 999)
    if (since) query = query.gte('updated_at', since)
    const page = must(await query) ?? []
    pulled.push(...page)
    if (page.length < 1000) break
  }
  stillHere()

  sync = getSync()
  const local = getData()
  const txs = new Map((local?.txs ?? []).map((t) => [t.id, t]))
  let changed = false
  for (const r of pulled) {
    if (r.id in sync.pending) continue
    const have = txs.get(r.id)
    if (r.deleted) changed = txs.delete(r.id) || changed
    else if (!have || have.cents !== r.cents || have.category !== r.category || have.note !== r.note || have.date !== r.date) {
      txs.set(r.id, { id: r.id, category: r.category as Category, cents: r.cents, note: r.note, date: r.date } satisfies Tx)
      changed = true
    }
  }
  const takeSettings = remote && !uploaded && !sync.settings && remote.currency && (!local || JSON.stringify(sorted(remote.budgets)) !== JSON.stringify(sorted(local.budgets)) || remote.currency !== local.currency || JSON.stringify(readPlans(remote.plans)) !== JSON.stringify(local.plans) || JSON.stringify(readCash(remote.cash)) !== JSON.stringify(local.cash))
  const settings = takeSettings ? { budgets: remote.budgets, currency: remote.currency, plans: remote.plans, cash: remote.cash } : local && { budgets: local.budgets, currency: local.currency, plans: local.plans, cash: local.cash }
  const empty = !local && !txs.size && !Object.keys(remote?.budgets ?? {}).length && !remote?.cash
  const next = empty || !settings ? local : changed || takeSettings ? readData({ ...settings, txs: [...txs.values()] }) : local
  store(next, { ...sync, cursor: pulled.at(-1)?.updated_at ?? cursor })
}
// A database check keeps budgets an object, which the generated types cannot express.
const sorted = (o: unknown) => Object.entries(o as object).sort(([a], [b]) => a.localeCompare(b))

/** Ties this device's entries to the account that just signed in. */
function link(user: string) {
  const sync = getSync()
  if (sync.user && sync.user !== user) {
    if (!confirm('This device holds entries from a different account. Remove them from this device and continue?')) return void supabase.auth.signOut({ scope: 'local' })
    // Reminders set up by the other account must not keep arriving here.
    void turnOffPush()
    wipe()
  } else void refreshPush().catch(() => {})
  if (getSync().user !== user) {
    const n = nextEdit()
    write(getData(), { user, linked: false, cursor: null, reset: null, settings: false, pending: Object.fromEntries((getData()?.txs ?? []).map((t) => [t.id, n])) })
  }
  void syncNow()
}

export async function signOut() {
  await syncNow()
  const { pending, settings } = getSync()
  const waiting = Object.keys(pending).length + (settings ? 1 : 0)
  if (waiting && !confirm(`${waiting} changes have not reached your account yet and will be lost. Sign out anyway?`)) return false
  await turnOffPush()
  await supabase.auth.signOut({ scope: 'local' })
  return wipe()
}

/** Removes every entry from the account and this device. Other devices clear themselves on their next sync. */
export async function deleteEverything() {
  const user = cloud.user
  if (!user) return void wipe()
  await running
  await turnOffPush()
  must(await supabase.from('push_subscriptions').delete().eq('user_id', user))
  must(await supabase.from('transactions').delete().eq('user_id', user))
  const row = must(await supabase.from('settings').upsert({ user_id: user, budgets: {}, plans: [], cash: null, currency: getData()?.currency ?? 'USD', reset_at: new Date().toISOString() }).select('reset_at').single())
  write(null, { user, linked: true, cursor: null, reset: row!.reset_at, settings: false, pending: {} })
}

supabase.auth.onAuthStateChange((event, session) => {
  const user = session?.user.id ?? null
  const isNew = user !== cloud.user
  set({ ready: true, user, email: session?.user.email ?? '', ...(event === 'PASSWORD_RECOVERY' && { recovery: true }), ...(!user && { state: 'idle', error: '' }) })
  // Supabase holds a lock during this callback, so its client can only be used after it returns.
  if (user && isNew) setTimeout(() => link(user))
})
let timer: ReturnType<typeof setTimeout>
onSaved(() => {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), 800)
})
addEventListener('online', () => void syncNow())
addEventListener('offline', () => cloud.user && set({ state: 'offline' }))
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void syncNow())
