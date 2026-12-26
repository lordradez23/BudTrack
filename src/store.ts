import { useSyncExternalStore } from 'react'
import { type Data, readData, type Tx } from './budget'

const KEY = 'budtrack'
const SYNC_KEY = 'budtrack-sync'

/** What this device still owes the account. `pending` maps entry ids to an edit number, so an edit made mid-upload is not lost. */
export type Sync = { user: string | null; linked: boolean; cursor: string | null; reset: string | null; settings: boolean; pending: Record<string, number> }
const NO_SYNC: Sync = { user: null, linked: false, cursor: null, reset: null, settings: false, pending: {} }

let edit = Date.now()
let sync: Sync = loadSync()
let data = load()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
export const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

function loadSync(): Sync {
  try {
    return { ...NO_SYNC, ...JSON.parse(localStorage.getItem(SYNC_KEY) ?? '{}') }
  } catch {
    return NO_SYNC
  }
}

function load(): Data | null {
  const raw = localStorage.getItem(KEY)
  if (!raw) return null
  try {
    return readData(JSON.parse(raw))
  } catch {
    // Keep the unreadable copy so a fresh start never destroys it.
    localStorage.setItem(`${KEY}-damaged-${Date.now()}`, raw)
    localStorage.removeItem(KEY)
    return null
  }
}

// Another open tab saved something.
addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === SYNC_KEY || e.key === null) {
    sync = loadSync()
    data = load()
    emit()
  }
})

/** Writes both records or neither. Returns false when the browser refuses to store them. */
export function write(next: Data | null, nextSync: Sync): boolean {
  const before = [localStorage.getItem(KEY), localStorage.getItem(SYNC_KEY)] as const
  const put = (key: string, value: string | null) => (value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value))
  try {
    put(KEY, next && JSON.stringify(next))
    put(SYNC_KEY, nextSync.user ? JSON.stringify(nextSync) : null)
  } catch {
    put(KEY, null)
    put(SYNC_KEY, null)
    put(KEY, before[0])
    put(SYNC_KEY, before[1])
    return false
  }
  data = next
  sync = nextSync
  emit()
  return true
}

export const changedIds = (before: Tx[], after: Tx[]) => {
  const old = new Map(before.map((t) => [t.id, t]))
  const ids: string[] = []
  for (const t of after) {
    if (old.get(t.id) !== t) ids.push(t.id)
    old.delete(t.id)
  }
  return [...ids, ...old.keys()]
}
export const nextEdit = () => ++edit

const saved = new Set<() => void>()
export const onSaved = (l: () => void) => void saved.add(l)

/** Saves a change made by the person, and queues it for their account when signed in. */
export function save(next: Data): boolean {
  let nextSync = sync
  if (sync.user) {
    const pending = { ...sync.pending }
    const n = nextEdit()
    for (const id of changedIds(data?.txs ?? [], next.txs)) pending[id] = n
    nextSync = { ...sync, pending, settings: sync.settings || data?.budgets !== next.budgets || data?.currency !== next.currency || data?.plans !== next.plans || data?.cash !== next.cash }
  }
  const ok = write(next, nextSync)
  if (ok) saved.forEach((l) => l())
  return ok
}

export const wipe = () => write(null, NO_SYNC)
export const getData = () => data
export const getSync = () => sync
export const useData = () => useSyncExternalStore(subscribe, getData)
export const useSync = () => useSyncExternalStore(subscribe, getSync)

type InstallEvent = Event & { prompt(): Promise<unknown> }
const install: { event: InstallEvent | null } = { event: null }
const setInstall = (event: InstallEvent | null) => {
  install.event = event
  emit()
}
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  setInstall(e as InstallEvent)
})
addEventListener('appinstalled', () => setInstall(null))
/** True once the browser offers to install the app. */
export const useCanInstall = () => useSyncExternalStore(subscribe, () => !!install.event)
export function installApp() {
  void install.event?.prompt()
  setInstall(null)
}
