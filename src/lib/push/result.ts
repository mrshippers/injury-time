/**
 * The score prompt: after a game the staff are asked for the score, so the
 * club's own result is in the app the same evening. Pure, so the daily job and
 * the tests share the rules.
 *
 * A result the manager types is the most trustworthy source there is, and it
 * needs no feed, no key and no third party.
 */
import { addDays, WEEKDAYS } from "@/lib/log/training";

import type { PushPayload } from "./send";

export type PromptFixture = { match_date: string; opponent: string; venue: "H" | "A"; competition: string; kickoff: string | null };

/** Asked from full time until three days after the game; after that it waits quietly on the club page. */
export const PROMPT_DAYS = 3;

/** Kick-off plus this long before a game counts as finished: 90 minutes, half time, stoppages, the walk off. */
const FINISHED_AFTER_MIN = 120;
/** No kick-off time: assume a 3pm game. */
const DEFAULT_KICKOFF = "15:00";

const minutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Played, unscored, and recent enough to still ask about. Newest first. */
export function awaitingScores<F extends PromptFixture>(
  fixtures: readonly F[],
  results: readonly { match_date: string; opponent: string }[],
  now: { date: string; time: string },
): F[] {
  const have = new Set(results.map((r) => `${r.match_date}|${r.opponent}`));
  const oldest = addDays(now.date, -PROMPT_DAYS);
  return fixtures
    .filter((f) => !have.has(`${f.match_date}|${f.opponent}`))
    .filter((f) => {
      if (f.match_date > now.date || f.match_date < oldest) return false;
      if (f.match_date < now.date) return true;
      return minutes(now.time) >= minutes(f.kickoff ?? DEFAULT_KICKOFF) + FINISHED_AFTER_MIN;
    })
    .sort((a, b) => b.match_date.localeCompare(a.match_date));
}

const weekday = (date: string): string => WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];

export function resultPromptPayload(f: PromptFixture, clubName: string, today: string): PushPayload {
  const [home, away] = f.venue === "H" ? [clubName, f.opponent] : [f.opponent, clubName];
  const ask = "Score and scorers, ten seconds.";
  return {
    title: `${home} v ${away}: what was the score?`,
    body: f.match_date === today ? ask : `${weekday(f.match_date)}'s game. ${ask}`,
    url: `/club?game=${f.match_date}#result-h`,
    tag: `result:${f.match_date}:${f.opponent}`,
  };
}
