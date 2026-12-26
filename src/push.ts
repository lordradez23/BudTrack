import { supabase } from './cloud'

// Public half of the key pair that only the Supabase `remind` function can sign with.
const PUBLIC_KEY = 'BDqZ4XDZtakc2lzP2tVZaPe-wxKfw4BKpEwfbSiUdUejmksFsdP4IKi9rExbZJ26o65huOB4hCUz5NpDWt_8lXg'

// The development server has no service worker to receive anything.
const supported = !import.meta.env.DEV && 'serviceWorker' in navigator && 'PushManager' in window
const current = async () => (supported ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : undefined)

export type PushState = 'unsupported' | 'blocked' | 'off' | 'on'
export async function pushState(): Promise<PushState> {
  if (!supported) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  return (await current()) ? 'on' : 'off'
}

async function register(sub: PushSubscription) {
  const { p256dh, auth } = sub.toJSON().keys!
  const { error } = await supabase.from('push_subscriptions').upsert({ endpoint: sub.endpoint, p256dh, auth, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone })
  if (error) throw new Error(error.message)
}

/** Asks for permission, so it must be called from a tap. */
export async function turnOnPush(): Promise<PushState> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off'
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PUBLIC_KEY })
  try {
    await register(sub)
  } catch (e) {
    await sub.unsubscribe()
    throw e
  }
  return 'on'
}

/** Stops reminders here. The address dies even if the server cannot be reached to forget it. */
export async function turnOffPush() {
  const sub = await current()
  if (!sub) return
  await sub.unsubscribe()
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
}

/** Keeps the saved address and time zone right when the browser or the person moves. */
export async function refreshPush() {
  const sub = await current()
  if (sub) await register(sub)
}

export async function testPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke<{ sent: number }>('remind', { method: 'POST' })
  if (error) throw new Error('The test could not be sent. Try again in a minute.')
  return data!.sent
}
