// Sends monthly investment reminders. The database calls it every hour; a signed-in person can call it to test their own devices.
import postgres from 'npm:postgres@3.4.7'
import webpush from 'npm:web-push@3.6.7'
import { duePlans } from './due.ts'

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 1 })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info' }
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })

type Device = { user_id: string; endpoint: string; p256dh: string; auth: string; time_zone: string; plans: unknown; currency: string }
type Keys = { publicKey: string; privateKey: string }

async function keys(): Promise<Keys> {
  const fresh = webpush.generateVAPIDKeys()
  await sql`update private.push_config set public_key = ${fresh.publicKey}, private_key = ${fresh.privateKey} where private_key is null`
  const [row] = await sql`select public_key, private_key from private.push_config`
  return { publicKey: row.public_key, privateKey: row.private_key }
}

/** `gone` devices are forgotten; `failed` ones are tried again next hour. */
async function send(device: Device, message: { title: string; body: string }, k: Keys): Promise<'sent' | 'gone' | 'failed'> {
  try {
    await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(message), {
      vapidDetails: { subject: 'https://budtrack-three.vercel.app', ...k }, TTL: 86400, timeout: 10000, urgency: 'high',
    })
    return 'sent'
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    if (status === 404 || status === 410) {
      await sql`delete from public.push_subscriptions where user_id = ${device.user_id} and endpoint = ${device.endpoint}`
      return 'gone'
    }
    console.error('Push failed', status ?? (e as Error).message)
    return 'failed'
  }
}

async function remindAll() {
  const k = await keys()
  const now = new Date()
  // shortcut: reads every device each hour, filter by time zone in SQL when there are thousands.
  const devices = await sql<Device[]>`select d.*, s.plans, s.currency from public.push_subscriptions d join public.settings s using (user_id) where s.plans <> '[]'`
  let sent = 0
  for (const device of devices) {
    try {
      const { month, due } = duePlans(device.plans, device.time_zone, now)
      if (!due.length) continue
      const done = await sql`select note from public.transactions where user_id = ${device.user_id} and category = 'transfer' and not deleted and date >= ${`${month}-01`}::date and date < ${`${month}-01`}::date + interval '1 month'`
      const open = due.filter((p) => !done.some((t) => t.note === p.name))
      if (!open.length) continue
      const claimed = await sql`insert into private.reminders_sent ${sql(open.map((p) => ({ user_id: device.user_id, endpoint: device.endpoint, plan_id: p.id, month })))} on conflict do nothing returning plan_id`
      const mine = open.filter((p) => claimed.some((c) => c.plan_id === p.id))
      if (!mine.length) continue
      const money = new Intl.NumberFormat('en', { style: 'currency', currency: device.currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 })
      const result = await send(device, { title: 'Time to invest for this month', body: mine.map((p) => `${p.name} ${money.format(p.cents / 100)}`).join(', ') }, k)
      if (result === 'sent') sent++
      if (result === 'failed') await sql`delete from private.reminders_sent where user_id = ${device.user_id} and endpoint = ${device.endpoint} and month = ${month} and plan_id in ${sql(mine.map((p) => p.id))}`
    } catch (e) {
      console.error('Skipped a device', (e as Error).message)
    }
  }
  return sent
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Not found' }, 404)
  try {
    const secret = req.headers.get('x-cron-secret')
    if (secret) {
      const [ok] = await sql`select 1 from private.push_config where cron_secret = ${secret}`
      return ok ? reply({ sent: await remindAll() }) : reply({ error: 'Not allowed' }, 401)
    }
    const who = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/user`, {
      headers: { Authorization: req.headers.get('Authorization') ?? '', apikey: req.headers.get('apikey') ?? '' },
    })
    if (!who.ok) return reply({ error: 'Sign in first' }, 401)
    const { id } = await who.json()
    const k = await keys()
    const devices = await sql<Device[]>`select * from public.push_subscriptions where user_id = ${id} limit 10`
    const results = await Promise.all(devices.map((d) => send(d, { title: 'Reminders are working', body: 'BudTrack will remind you here on your investing days.' }, k)))
    return reply({ sent: results.filter((r) => r === 'sent').length })
  } catch (e) {
    console.error(e)
    return reply({ error: 'Something went wrong' }, 500)
  }
})
