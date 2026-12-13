import { describe, expect, it } from "vitest";

import { checkTable, gamesForClub, isClub, newFixturesOnly, type ReadGame, type ReadTableRow } from "@/lib/club/screenshot";

const row = (position: number, team: string, won: number, drawn: number, lost: number, gf: number | null = 10, ga: number | null = 5, points?: number): ReadTableRow => ({
  position,
  team,
  played: won + drawn + lost,
  won,
  drawn,
  lost,
  gf,
  ga,
  gd: gf !== null && ga !== null ? gf - ga : null,
  points: points ?? won * 3 + drawn,
});

describe("matching the club's own name", () => {
  it("ignores case, FC and the way '&' is written", () => {
    expect(isClub("Belstone FC", "Belstone")).toBe(true);
    expect(isClub("BELSTONE", "Belstone")).toBe(true);
    expect(isClub("Staines and Lammas", "Staines & Lammas (Middlesex)")).toBe(true);
    expect(isClub("Brook House", "Belstone")).toBe(false);
  });
});

describe("a league table read from a screenshot", () => {
  const table = [row(1, "Brook House", 19, 5, 3, 76, 33), row(2, "Wembley", 16, 4, 6, 69, 38), row(3, "Belstone FC", 12, 3, 9, 55, 34)];

  it("becomes the club's table, dated, with the club marked as us", () => {
    const out = checkTable(table, "Belstone", "2026-12-12");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.standings).toHaveLength(3);
    expect(out.standings[2]).toMatchObject({ position: 3, team: "Belstone FC", played: 24, points: 39, gf: 55, ga: 34, gd: 21, as_of: "2026-12-12", is_us: true });
    expect(out.standings[0].is_us).toBe(false);
    expect(out.warnings).toEqual([]);
  });

  it("refuses a table the club is not in: that is somebody else's league, or a crop", () => {
    const out = checkTable(table.slice(0, 2), "Belstone", "2026-12-12");
    expect(out).toEqual({ ok: false, error: "Belstone is not in that table. Check it is your league and the whole table is in the picture." });
  });

  it("refuses an empty read", () => {
    expect(checkTable([], "Belstone", "2026-12-12").ok).toBe(false);
  });

  it("refuses a table with the same position or team twice: the read went wrong", () => {
    expect(checkTable([...table, row(3, "Molesey", 11, 4, 12)], "Belstone", "2026-12-12").ok).toBe(false);
    expect(checkTable([...table, row(4, "Wembley", 1, 1, 1)], "Belstone", "2026-12-12").ok).toBe(false);
  });

  it("keeps a row whose games do not add up, but says so", () => {
    const bad = { ...row(2, "Wembley", 16, 4, 6, 69, 38), played: 27 };
    const out = checkTable([table[0], bad, table[2]], "Belstone", "2026-12-12");
    expect(out.ok && out.warnings).toEqual(["Wembley: 27 played but 26 won, drawn and lost"]);
  });

  it("keeps a points total that does not match the results, and says so: it may be a deduction", () => {
    const docked = row(2, "Wembley", 16, 4, 6, 69, 38, 49);
    const out = checkTable([table[0], docked, table[2]], "Belstone", "2026-12-12");
    expect(out.ok && out.warnings).toEqual(["Wembley: 49 points, results say 52 (a deduction?)"]);
  });

  it("uses goal difference from the picture when goals for and against are not shown", () => {
    const thin = { ...row(3, "Belstone", 12, 3, 9, null, null), gd: 21 };
    const out = checkTable([table[0], table[1], thin], "Belstone", "2026-12-12");
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.standings[2]).toMatchObject({ gd: 21 });
    expect(out.warnings).toContain("goals for and against are not in the picture");
  });
});

describe("fixtures and results read from a screenshot", () => {
  const g = (date: string | null, home: string, away: string, hs: number | null = null, as: number | null = null, kickoff: string | null = "15:00"): ReadGame => ({
    date,
    kickoff,
    home,
    away,
    home_score: hs,
    away_score: as,
    competition: "Combined Counties Div 1",
  });

  it("keeps only the club's own games, the right way round", () => {
    const out = gamesForClub([g("2026-12-19", "Edgware & Kingsbury", "Belstone"), g("2026-12-19", "Wembley", "Westside"), g("2027-01-16", "Belstone FC", "Wembley")], "Belstone", "2026-12-13");
    expect(out.fixtures).toEqual([
      { match_date: "2026-12-19", kickoff: "15:00", opponent: "Edgware & Kingsbury", venue: "A", competition: "Combined Counties Div 1" },
      { match_date: "2027-01-16", kickoff: "15:00", opponent: "Wembley", venue: "H", competition: "Combined Counties Div 1" },
    ]);
    expect(out.results).toEqual([]);
  });

  it("turns a played game with a score into a result, goals from the club's side", () => {
    const out = gamesForClub([g("2026-12-05", "Oxhey Jets", "Belstone", 4, 1)], "Belstone", "2026-12-13");
    expect(out.results).toEqual([
      expect.objectContaining({ match_date: "2026-12-05", opponent: "Oxhey Jets", venue: "A", goals_for: 1, goals_against: 4, scorers: [], source: "screenshot" }),
    ]);
  });

  it("skips a game with no date, or a score dated in the future, and says how many", () => {
    const out = gamesForClub([g(null, "Belstone", "Wembley"), g("2027-01-16", "Belstone", "Wembley", 2, 0)], "Belstone", "2026-12-13");
    expect(out.results).toEqual([]);
    expect(out.fixtures).toEqual([]);
    expect(out.warnings).toEqual(["2 games skipped: no date, or a score for a game not yet played"]);
  });

  it("refuses a picture with none of the club's games in it", () => {
    const out = gamesForClub([g("2026-12-19", "Wembley", "Westside")], "Belstone", "2026-12-13");
    expect(out.error).toBe("None of those games are Belstone's. Check it is your fixture list.");
  });
});

describe("adding fixtures from a picture", () => {
  it("adds only games the diary does not already have, and never removes any", () => {
    const existing = [{ match_date: "2026-12-19", opponent: "Edgware & Kingsbury" }];
    const incoming = [
      { match_date: "2026-12-19", kickoff: "15:00", opponent: "edgware & kingsbury", venue: "A" as const, competition: "League" },
      { match_date: "2027-01-16", kickoff: "15:00", opponent: "Wembley", venue: "H" as const, competition: "League" },
    ];
    expect(newFixturesOnly(existing, incoming).map((f) => f.opponent)).toEqual(["Wembley"]);
  });
});
