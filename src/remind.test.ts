import { describe, expect, it } from 'vitest'
import { duePlans } from '../supabase/functions/remind/due'

const plan = (day: number, id = 'bamboo') => ({ id, name: 'Bamboo', cents: 5000, day })
const ids = (plans: unknown, zone: string, at: string) => duePlans(plans, zone, new Date(at)).due.map((p) => p.id)

describe('monthly reminders', () => {
  it('waits until 9am where the phone is', () => {
    expect(ids([plan(5)], 'Africa/Lagos', '2026-12-05T07:59:00Z')).toEqual([])
    expect(ids([plan(5)], 'Africa/Lagos', '2026-12-05T08:05:00Z')).toEqual(['bamboo'])
    expect(ids([plan(5)], 'Africa/Lagos', '2026-12-06T08:05:00Z')).toEqual([])
  })
  it('uses the local day and month', () => {
    const r = duePlans([plan(1)], 'Pacific/Auckland', new Date('2026-12-31T20:30:00Z'))
    expect([r.month, r.due.length]).toEqual(['2027-01', 1])
  })
  it('moves day 31 to the end of short months', () => {
    expect(ids([plan(31)], 'UTC', '2027-02-28T09:05:00Z')).toEqual(['bamboo'])
    expect(ids([plan(31)], 'UTC', '2028-02-28T09:05:00Z')).toEqual([])
    expect(ids([plan(31)], 'UTC', '2028-02-29T09:05:00Z')).toEqual(['bamboo'])
  })
  it('ignores damaged plans', () => {
    expect(ids([null, { id: 1 }, { ...plan(5), cents: 'x' }, plan(5, 'ok')], 'UTC', '2026-12-05T10:00:00Z')).toEqual(['ok'])
    expect(ids('nope', 'UTC', '2026-12-05T10:00:00Z')).toEqual([])
  })
})
