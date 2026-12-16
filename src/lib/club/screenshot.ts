/**
 * The checks between what Claude reads off a screenshot and what gets written.
 *
 * A manager photographs their league table or fixture list wherever they
 * already see it (Full-Time, the league site, a WhatsApp post) and the app
 * reads it. No feed, no key, no third party. A read is never trusted on its
 * own: it must contain the club, must not contradict itself, and anything odd
 * is shown to the manager before they confirm. Pure, so the rules are tested once.
 */
import type { SeasonFixture, SeasonResult, SeasonStanding } from "@/lib/league/normalise";

export type ReadTableRow = {
  position: number;
  team: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number | null;
  ga: number | null;
  gd: number | null;
  points: number;
};

export type ReadGame = {
  date: string | null;
  kickoff: string | null;
  home: string;
  away: string;
  home_score: number | null;
  away_score: number | null;
  competition: string | null;
};

const norm = (name: string): string =>
  name
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && w !== "fc" && w !== "afc")
    .join(" ");

/** "Belstone FC" is Belstone; "Staines and Lammas" is "Staines & Lammas (Middlesex)". */
export function isClub(name: string, clubName: string): boolean {
  return norm(name) !== "" && norm(name) === norm(clubName);
}

export type TableCheck = { ok: true; standings: SeasonStanding[]; warnings: string[] } | { ok: false; error: string };

export function checkTable(rows: readonly ReadTableRow[], clubName: string, asOf: string): TableCheck {
  if (!rows.length) return { ok: false, error: "No table could be read from that picture." };
  if (!rows.some((r) => isClub(r.team, clubName))) {
    return { ok: false, error: `${clubName} is not in that table. Check it is your league and the whole table is in the picture.` };
  }
  const positions = new Set(rows.map((r) => r.position));
  const teams = new Set(rows.map((r) => norm(r.team)));
  if (positions.size !== rows.length || teams.size !== rows.length) {
    return { ok: false, error: "That table read with a team or a position twice. Try a clearer picture." };
  }

  const warnings: string[] = [];
  if (rows.some((r) => r.gf === null || r.ga === null)) warnings.push("goals for and against are not in the picture");
  const standings = [...rows]
    .sort((a, b) => a.position - b.position)
    .map((r): SeasonStanding => {
      const games = r.won + r.drawn + r.lost;
      if (games !== r.played) warnings.push(`${r.team}: ${r.played} played but ${games} won, drawn and lost`);
      const expected = r.won * 3 + r.drawn;
      if (expected !== r.points) warnings.push(`${r.team}: ${r.points} points, results say ${expected} (a deduction?)`);
      const gf = r.gf ?? 0;
      const ga = r.ga ?? 0;
      return {
        as_of: asOf,
        position: r.position,
        team: r.team,
        played: r.played,
        won: r.won,
        drawn: r.drawn,
        lost: r.lost,
        gf,
        ga,
        gd: r.gd ?? gf - ga,
        points: r.points,
        home: {},
        away: {},
        is_us: isClub(r.team, clubName),
      };
    });
  return { ok: true, standings, warnings };
}

export type GamesCheck = { results: SeasonResult[]; fixtures: SeasonFixture[]; warnings: string[]; error?: string };

export function gamesForClub(games: readonly ReadGame[], clubName: string, today: string): GamesCheck {
  const ours = games.filter((g) => isClub(g.home, clubName) || isClub(g.away, clubName));
  if (!ours.length) return { results: [], fixtures: [], warnings: [], error: `None of those games are ${clubName}'s. Check it is your fixture list.` };

  const results: SeasonResult[] = [];
  const fixtures: SeasonFixture[] = [];
  let skipped = 0;
  for (const g of ours) {
    const home = isClub(g.home, clubName);
    const opponent = home ? g.away : g.home;
    const venue = home ? "H" : "A";
    const competition = g.competition?.trim() || "League";
    const scored = g.home_score !== null && g.away_score !== null;
    if (!g.date || (scored && g.date > today)) {
      skipped += 1;
      continue;
    }
    if (scored) {
      results.push({
        match_date: g.date,
        competition,
        opponent,
        venue,
        goals_for: home ? g.home_score! : g.away_score!,
        goals_against: home ? g.away_score! : g.home_score!,
        ht_for: null,
        ht_against: null,
        attendance: null,
        scorers: [],
        source: "screenshot",
      });
    } else if (g.date >= today) {
      fixtures.push({ match_date: g.date, kickoff: g.kickoff, opponent, venue, competition });
    }
  }
  const warnings = skipped ? [`${skipped} game${skipped === 1 ? "" : "s"} skipped: no date, or a score for a game not yet played`] : [];
  return { results, fixtures, warnings };
}

/** A picture may show part of a season: it only ever adds games, never removes one. */
export function newFixturesOnly<F extends { match_date: string; opponent: string }>(existing: readonly { match_date: string; opponent: string }[], incoming: readonly F[]): F[] {
  const have = new Set(existing.map((f) => `${f.match_date}|${norm(f.opponent)}`));
  return incoming.filter((f) => !have.has(`${f.match_date}|${norm(f.opponent)}`));
}
