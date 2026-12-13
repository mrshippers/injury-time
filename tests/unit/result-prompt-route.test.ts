import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The score-prompt cron's endings: done (staff asked, games named),
 * nothing-to-do (no game waiting), DEGRADED (a read failed; an empty evening
 * is never reported when the queries could not run). Belstone, a real club
 * shown from public data, is never asked.
 */
const pushToClub = vi.fn()
vi.mock('@/lib/push/send', () => ({ pushToClub }))

type Res = { data: unknown[] | null; error: { message: string } | null }
let tables: Record<string, Res>

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'in']) chain[m] = () => chain
      chain.then = (ok: (r: Res) => unknown) => Promise.resolve(tables[table] ?? { data: [], error: null }).then(ok)
      return chain
    },
  }),
}))

const { GET } = await import('@/app/api/cron/result-prompt/route')
const authed = () => new Request('http://x/api/cron/result-prompt', { headers: { authorization: 'Bearer s3cret' } })

beforeEach(() => {
  process.env.CRON_SECRET = 's3cret'
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-12T17:30:00Z')) // 17:30 in London in December
  tables = {
    clubs: { data: [{ id: 'k', name: 'Kilburn FC', is_demo: false, demo_writable: false }], error: null },
    fixtures: { data: [{ match_date: '2026-12-12', opponent: 'Brook House', venue: 'H', competition: 'League', kickoff: '15:00:00' }], error: null },
    results: { data: [], error: null },
  }
  pushToClub.mockReset().mockResolvedValue({ sent: 1, pruned: 0, failed: 0 })
})

describe('score prompt', () => {
  it('refuses without the cron secret, and sends nothing', async () => {
    const res = await GET(new Request('http://x/api/cron/result-prompt'))
    expect(res.status).toBe(401)
    expect(pushToClub).not.toHaveBeenCalled()
  })

  it('asks the manager and coaches for the score of a finished game, honouring their setting', async () => {
    const body = await (await GET(authed())).json()
    expect(body.status).toBe('done')
    expect(pushToClub).toHaveBeenCalledTimes(1)
    const [clubId, roles, payload, except, pref] = pushToClub.mock.calls[0]
    expect(clubId).toBe('k')
    expect(roles).toEqual(['manager', 'coach'])
    expect(payload.title).toBe('Kilburn FC v Brook House: what was the score?')
    expect(except).toBeNull()
    expect(pref).toBe('result_prompt')
  })

  it('nothing-to-do when the score is already in', async () => {
    tables.results = { data: [{ match_date: '2026-12-12', opponent: 'Brook House' }], error: null }
    const body = await (await GET(authed())).json()
    expect(body.status).toBe('nothing-to-do')
    expect(pushToClub).not.toHaveBeenCalled()
  })

  it('never asks a read-only demo club such as Belstone', async () => {
    tables.clubs = { data: [{ id: 'b', name: 'Belstone', is_demo: true, demo_writable: false }], error: null }
    const body = await (await GET(authed())).json()
    expect(body.status).toBe('nothing-to-do')
    expect(pushToClub).not.toHaveBeenCalled()
  })

  it('DEGRADED, not nothing-to-do, when the fixtures cannot be read', async () => {
    tables.fixtures = { data: null, error: { message: 'permission denied' } }
    const res = await GET(authed())
    expect(res.status).toBe(503)
    expect((await res.json()).status).toBe('degraded')
  })

  it('a push that fails to send is reported, not fatal: the game still waits on the club page', async () => {
    pushToClub.mockRejectedValue(new Error('push service down'))
    const res = await GET(authed())
    expect(res.status).toBe(503)
    const body = await res.json()
    expect(body.status).toBe('degraded')
    expect(JSON.stringify(body)).toContain('Kilburn FC')
  })
})
