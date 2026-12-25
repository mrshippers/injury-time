import { addDays } from '@/lib/log/training'
import { awaitingScores, PROMPT_DAYS, resultPromptPayload, type PromptFixture } from '@/lib/push/result'
import { pushToClub } from '@/lib/push/send'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Score prompt.
 *
 * Once an evening, for every club: a game that has finished and has no score
 * yet gets one push to the manager and coaches, asking for it. The push opens
 * the result form on that game. Asked from full time until three days after,
 * then the game waits quietly on the club page.
 *
 * Why it exists: a club's own result, typed by someone who was there, needs no
 * league feed, no key and no third party. This is the default way results reach
 * Injury Time.
 *
 * What it deliberately does NOT do:
 *
 *  - It never writes a result. No answer means no result, never a guess.
 *  - It does not touch Belstone, a real club shown from public data.
 *  - It does not send to anyone who turned the score prompt off (lib/push/prefs.ts).
 *  - It sends at most one push per game per evening: the tag lets the phone
 *    replace yesterday's ask instead of stacking them.
 *
 * Endings are three: done, nothing-to-do, and DEGRADED. A run whose queries
 * fail must not report a quiet evening.
 */
export const dynamic = 'force-dynamic'

const MAX_CONSECUTIVE_FAILURES = 3

type Degraded = { status: 'degraded'; club: string; reason: string }
type Summary = { status: 'done' | 'nothing-to-do'; club: string; asked?: string[] }

function londonNow(at = new Date()): { date: string; time: string } {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(at)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false }).format(at)
  return { date, time }
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'unauthorised' }, { status: 401 })
  }

  const db = createAdminClient()
  const all = await db.from('clubs').select('id, name, is_demo, demo_writable')
  if (all.error) return Response.json({ status: 'degraded', club: '-', reason: `clubs: ${all.error.message}` }, { status: 503 })
  const clubs = (all.data ?? []).filter((c) => c.demo_writable === true || c.is_demo === false)
  if (!clubs.length) return Response.json({ status: 'nothing-to-do', club: '-' } satisfies Summary)

  const now = londonNow()
  const since = addDays(now.date, -PROMPT_DAYS)
  const out: (Summary | Degraded)[] = []
  let consecutive = 0

  for (const club of clubs) {
    if (consecutive >= MAX_CONSECUTIVE_FAILURES) {
      out.push({ status: 'degraded', club: club.name, reason: 'skipped: too many failures in a row' })
      continue
    }
    try {
      const [fixtures, results] = await Promise.all([
        db.from('fixtures').select('match_date, opponent, venue, competition, kickoff').eq('club_id', club.id).gte('match_date', since).lte('match_date', now.date),
        db.from('results').select('match_date, opponent').eq('club_id', club.id).gte('match_date', since),
      ])
      if (fixtures.error || results.error) throw new Error((fixtures.error ?? results.error)!.message)

      const waiting = awaitingScores((fixtures.data ?? []) as PromptFixture[], results.data ?? [], now)
      if (!waiting.length) {
        out.push({ status: 'nothing-to-do', club: club.name })
        consecutive = 0
        continue
      }
      for (const game of waiting) {
        await pushToClub(club.id, ['manager', 'coach'], resultPromptPayload(game, club.name, now.date), null, 'result_prompt')
      }
      out.push({ status: 'done', club: club.name, asked: waiting.map((g) => `${g.match_date} v ${g.opponent}`) })
      consecutive = 0
    } catch (e) {
      consecutive += 1
      out.push({ status: 'degraded', club: club.name, reason: (e as Error).message })
    }
  }

  const degraded = out.filter((o): o is Degraded => o.status === 'degraded')
  if (degraded.length) return Response.json({ status: 'degraded', clubs: out }, { status: 503 })
  const asked = out.filter((o) => o.status === 'done')
  if (!asked.length) return Response.json({ status: 'nothing-to-do', clubs: out })
  return Response.json({ status: 'done', clubs: out })
}
