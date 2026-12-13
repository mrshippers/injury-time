import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const { awaitingScores, resultPromptPayload, PROMPT_DAYS } = await import("@/lib/push/result");

const fx = (match_date: string, opponent: string, venue: "H" | "A" = "H", kickoff: string | null = "15:00") => ({
  match_date,
  opponent,
  venue,
  competition: "Combined Counties Div 1",
  kickoff,
});

describe("which games are waiting for a score", () => {
  it("asks about a game played today once it has had time to finish", () => {
    expect(awaitingScores([fx("2026-12-12", "Brook House")], [], { date: "2026-12-12", time: "17:30" })).toHaveLength(1);
  });
  it("does not ask while a game could still be going", () => {
    expect(awaitingScores([fx("2026-12-12", "Brook House", "H", "15:00")], [], { date: "2026-12-12", time: "16:30" })).toEqual([]);
    expect(awaitingScores([fx("2026-12-12", "Brook House", "H", "19:45")], [], { date: "2026-12-12", time: "17:30" })).toEqual([]);
  });
  it("asks about an evening game the next day", () => {
    expect(awaitingScores([fx("2026-12-15", "Langley", "A", "19:45")], [], { date: "2026-12-16", time: "17:30" })).toHaveLength(1);
  });
  it("does not ask about a game that already has a score", () => {
    const results = [{ match_date: "2026-12-12", opponent: "Brook House" }];
    expect(awaitingScores([fx("2026-12-12", "Brook House")], results, { date: "2026-12-12", time: "17:30" })).toEqual([]);
  });
  it("does not ask about games still to come", () => {
    expect(awaitingScores([fx("2026-12-19", "Edgware & Kingsbury")], [], { date: "2026-12-12", time: "17:30" })).toEqual([]);
  });
  it("asks for three days, then leaves the game waiting quietly on the club page", () => {
    const at = (date: string) => awaitingScores([fx("2026-12-12", "Brook House")], [], { date, time: "17:30" });
    expect(PROMPT_DAYS).toBe(3);
    expect(at("2026-12-14")).toHaveLength(1);
    expect(at("2026-12-15")).toHaveLength(1);
    expect(at("2026-12-16")).toEqual([]);
  });
  it("treats a game with no kick-off time as a 3pm Saturday-style game", () => {
    expect(awaitingScores([fx("2026-12-12", "Brook House", "H", null)], [], { date: "2026-12-12", time: "16:30" })).toEqual([]);
    expect(awaitingScores([fx("2026-12-12", "Brook House", "H", null)], [], { date: "2026-12-12", time: "17:30" })).toHaveLength(1);
  });
});

describe("the score prompt", () => {
  it("names the game the way round it was played", () => {
    expect(resultPromptPayload(fx("2026-12-12", "Brook House", "H"), "Belstone", "2026-12-12")).toMatchObject({ title: "Belstone v Brook House: what was the score?" });
    expect(resultPromptPayload(fx("2026-12-05", "Oxhey Jets", "A"), "Belstone", "2026-12-05").title).toBe("Oxhey Jets v Belstone: what was the score?");
  });
  it("says which day once it is not today's game", () => {
    expect(resultPromptPayload(fx("2026-12-12", "Brook House"), "Belstone", "2026-12-12").body).toBe("Score and scorers, ten seconds.");
    expect(resultPromptPayload(fx("2026-12-12", "Brook House"), "Belstone", "2026-12-13").body).toBe("Saturday's game. Score and scorers, ten seconds.");
  });
  it("opens the result form on that game, and is tagged so a phone shows one per game", () => {
    const p = resultPromptPayload(fx("2026-12-12", "Brook House"), "Belstone", "2026-12-12");
    expect(p.url).toBe("/club?game=2026-12-12#result-h");
    expect(p.tag).toBe("result:2026-12-12:Brook House");
  });
});
