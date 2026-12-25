import { expect, it } from 'vitest'
import { EXPENSE_CATEGORIES } from './budget'

const migrations = import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true })

it('allows the same categories in the database as in the app', () => {
  const sql = Object.keys(migrations).sort().map((k) => migrations[k]).join('\n')
  const latest = [...sql.matchAll(/category in \(([^)]*)\)/g)].at(-1)![1]
  const allowed = [...latest.matchAll(/'(\w+)'/g)].map((m) => m[1])
  expect(allowed.sort()).toEqual([...EXPENSE_CATEGORIES.map((c) => c.id), 'income', 'transfer'].sort())
})
