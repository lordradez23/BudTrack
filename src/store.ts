import { useSyncExternalStore } from 'react'
import { type Data, readData } from './budget'

const KEY = 'budtrack'
let data = load()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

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
  if (e.key === KEY || e.key === null) {
    data = load()
    emit()
  }
})

/** Returns false, leaving everything as it was, when the browser refuses to store the change. */
export function save(next: Data | null): boolean {
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next))
    else localStorage.removeItem(KEY)
  } catch {
    return false
  }
  data = next
  emit()
  return true
}

export const getData = () => data
export const useData = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getData,
  )

type InstallEvent = Event & { prompt(): Promise<unknown> }
export const install: { event: InstallEvent | null } = { event: null }
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  install.event = e as InstallEvent
})
addEventListener('appinstalled', () => (install.event = null))
