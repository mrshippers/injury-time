import { describe, expect, it } from "vitest";
import snapshot from "../fixtures/belstone-2026-09-26.json";
import liveSnapshot from "../../scripts/belstone-2026-27.json";
import { mapFixturesResults } from "../../src/lib/league/fwp";
import {
  divisionLine,
  formLetters,
  fromSnapshot,
  goalsByScorer,
  matchPlayer,
  normaliseKickoff,
  ourStanding,
  parseScorer,
  progressFrom,
  type Snapshot,
} from "../../src/lib/league/normalise";

const season = fromSnapshot(snapshot as Snapshot);

describe("kickoff", () => {
  it("turns the feed's clock words into 24h", () => {
    expect(normaliseKickoff("3pm")).toBe("15:00");
    expect(normaliseKickoff("7.45pm")).toBe("19:45");
    expect(normaliseKickoff("11.30am")).toBe("11:30");
    expect(normaliseKickoff("1pm")).toBe("13:00");
    expect(normaliseKickoff("12pm")).toBe("12:00");
    expect(normaliseKickoff("15:00")).toBe("15:00");
    expect(normaliseKickoff("")).toBeNull();
    expect(normaliseKickoff("tbc")).toBeNull();
  });
});

describe("scorers", () => {
  it("reads a surname and a count", () => {
    expect(parseScorer("Mcnally (2, 1 pen)")).toEqual({ name: "Mcnally", goals: 2 });
    expect(parseScorer("Gavin (2)")).toEqual({ name: "Gavin", goals: 2 });
    expect(parseScorer("Joaquim")).toEqual({ name: "Joaquim", goals: 1 });
    expect(parseScorer("Smith (pen)")).toEqual({ name: "Smith", goals: 1 });
    expect(parseScorer("Jones (og)")).toBeNull();
  });
  it("tallies the season from the snapshot", () => {
    const goals = Object.fromEntries(goalsByScorer(season.results).map((g) => [g.name, g.goals]));
    expect(goals.Mcnally).toBe(7);
    expect(goals.Gavin).toBe(6);
    expect(goals.Thomaj).toBe(5);
    expect(goals.Akinbulumo).toBe(4);
    expect(goals.Tomkins).toBe(4);
    expect(goals.Kimber).toBe(3);
    expect(goals["Agyeman-Duah"]).toBe(2);
    expect(goals.Ndukuba).toBe(2);
    expect(goals.Gilmas).toBe(1);
    const total = Object.values(goals).reduce((a, b) => a + b, 0);
    // 42 scored in every competition to 26 sep; the two at Enfield in the Vase have no names on the feed
    expect(total).toBe(40);
  });
});

describe("scorer spellings", () => {
  it("a case-only difference is one scorer, never two rows that overwrite each other", () => {
    expect(goalsByScorer([{ scorers: ["Mcnally (2)"] }, { scorers: ["McNally (pen)"] }])).toEqual([{ name: "Mcnally", goals: 3 }]);
  });
});

describe("the live snapshot", () => {
  const live = fromSnapshot(liveSnapshot as Snapshot);
  it("carries the cups, played and still to come", () => {
    expect(live.results.filter((r) => !/Combined Counties/.test(r.competition)).map((r) => r.competition)).toEqual(["FA Vase 1Q", "FA Vase 2Q", "Herts Cup 1", "CCL Div One Challenge Cup 1", "FA Vase 1", "Herts Cup 2", "FA Vase 2", "CCL Div One Challenge Cup 2", "FA Vase 3"]);
    expect(live.fixtures.filter((f) => /Vase|Cup/.test(f.competition)).map((f) => f.opponent)).toEqual(["Larkfield & New Hythe"]);
  });
  it("is dated by its table, not by the day it was read", () => {
    expect(live.asOf).toBe("2026-12-12");
    expect(ourStanding(live.standings)?.played).toBe(24);
  });
});

describe("the snapshot as a season", () => {
  it("splits played from still to play", () => {
    expect(season.results).toHaveLength(17);
    expect(season.fixtures).toHaveLength(31);
    expect(season.fixtures[0]).toEqual({ match_date: "2026-10-03", kickoff: "15:00", opponent: "Woodley United", venue: "A", competition: "Combined Counties Div 1" });
    expect(season.results[0].scorers).toEqual(["Joaquim", "Ocran", "Camara", "Gavin"]);
    expect(season.results[0].ht_for).toBe(1);
  });
  it("reads the table with our row marked", () => {
    expect(season.standings).toHaveLength(22);
    const us = ourStanding(season.standings)!;
    expect(us.team).toBe("Belstone");
    expect(us.position).toBe(6);
    expect([us.played, us.won, us.drawn, us.lost, us.gf, us.ga, us.gd, us.points]).toEqual([14, 8, 3, 3, 31, 14, 17, 27]);
    expect(us.home).toEqual({ p: 7, w: 6, d: 1, l: 0 });
  });
  it("league results alone make the points line, and the table agrees", () => {
    expect(season.progress).toHaveLength(14);
    expect(season.progress[season.progress.length - 1]).toEqual({ match_no: 14, match_date: "2026-09-22", points: 27, position: 6 });
    expect(season.progress.map((p) => p.points)).toEqual([3, 6, 6, 9, 12, 12, 12, 15, 18, 21, 22, 23, 24, 27]);
    expect(progressFrom([], null)).toEqual([]);
  });
  it("carries appearances and form", () => {
    expect(season.appearances).toHaveLength(20);
    expect(season.appearances[0]).toEqual({ name: "Daniel Flynn", apps: 15 });
    expect(formLetters(season.results)).toEqual(["D", "W", "D", "D", "W", "W"]);
  });
});

describe("matching feed names to players", () => {
  const players = [{ name: "Jordan Mcnally" }, { name: "James Kimber" }, { name: "Jack Kimber" }, { name: "Hodje Joaquim" }];
  it("matches a surname when exactly one player carries it", () => {
    expect(matchPlayer("Mcnally", players)?.name).toBe("Jordan Mcnally");
    expect(matchPlayer("Jordan Mcnally", players)?.name).toBe("Jordan Mcnally");
    expect(matchPlayer("joaquim", players)?.name).toBe("Hodje Joaquim");
  });
  it("refuses to guess between two Kimbers", () => {
    expect(matchPlayer("Kimber", players)).toBeNull();
    expect(matchPlayer("Nobody", players)).toBeNull();
  });
});

describe("the api mapper", () => {
  it("skips what it cannot read and never invents a score", () => {
    const body = {
      "fixtures-results": {
        matches: [
          { date: "2026-09-05", time: "3pm", "home-team": { name: "Belstone" }, "away-team": { name: "Westside" }, competition: { name: "Combined Counties Div 1" } },
          { date: "2026-08-29", "home-team": { name: "Belstone", score: 3 }, "away-team": { name: "Spelthorne Sports", score: 1 }, competition: { name: "Combined Counties Div 1" }, attendance: 67 },
          { "home-team": { name: "x" } },
        ],
      },
    };
    const { results, fixtures } = mapFixturesResults(body, "Belstone");
    expect(fixtures).toEqual([{ match_date: "2026-09-05", kickoff: "15:00", opponent: "Westside", venue: "H", competition: "Combined Counties Div 1" }]);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ opponent: "Spelthorne Sports", venue: "H", goals_for: 3, goals_against: 1, attendance: 67, source: "fwp" });
  });
});

describe("division line", () => {
  it("drops the word the league name and division share", () => {
    expect(divisionLine("Spartan South Midlands Premier", "Premier Division")).toBe("Spartan South Midlands Premier Division");
  });
  it("joins plainly when nothing overlaps", () => {
    expect(divisionLine("Combined Counties League", "Division One")).toBe("Combined Counties League Division One");
  });
  it("keeps whichever already contains the other", () => {
    expect(divisionLine("Isthmian League", "Isthmian League Premier Division")).toBe("Isthmian League Premier Division");
    expect(divisionLine("Hellenic League Division One", "division one")).toBe("Hellenic League Division One");
  });
  it("copes with a missing half", () => {
    expect(divisionLine("Hellenic League", null)).toBe("Hellenic League");
    expect(divisionLine("", "Division One")).toBe("Division One");
  });
});
