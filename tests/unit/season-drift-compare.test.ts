import { describe, expect, it } from "vitest";

import { refreshSeason } from "@/lib/league";

/**
 * The route test stubs refreshSeason, so the before-vs-after comparison that
 * decides "did anything move since last night" runs here, unstubbed.
 */
type Row = Record<string, unknown>;

function fakeDb(tables: Record<string, Row[]>) {
  return {
    from: (name: string) => {
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "limit", "update", "upsert"]) chain[m] = () => chain;
      chain.then = (ok: (v: unknown) => unknown) => ok({ data: tables[name] ?? [], error: null });
      return chain;
    },
  } as never;
}

const result = { match_date: "2026-10-10", opponent: "Baldock Town", venue: "H", competition: "League", goals_for: 4, goals_against: 2, scorers: ["Kane"] };
const data = {
  asOf: "2026-10-10", results: [result], fixtures: [], progress: [],
  standings: [{ team: "Belstone" }], appearances: [{ name: "Alan Kane", apps: 7 }], goals: [],
};
const player = (apps: number) => ({ id: "p1", name: "Alan Kane", external_stats: { apps } });
const run = (tables: Record<string, Row[]>) =>
  refreshSeason(fakeDb(tables), { id: "c1", name: "Belstone", slug: "belstone" }, { source: "snapshot", data: data as never }, "2026-10-11");

const same = { results: [result], league_standings: [{ id: "s1" }], players: [player(7)] };

describe("season drift comparison", () => {
  it("reports nothing moved when the database already matches the feed", async () => {
    const r = await run(same);
    expect([r.resultsChanged, r.resultsDetail, r.playersChanged, r.tableNew]).toEqual([[], [], [], false]);
    expect(r.playersUpdated).toEqual(["Alan Kane"]);
  });

  it.each([
    ["score", { goals_for: 3 }],
    ["scorers", { scorers: [] }],
  ])("reports a result whose %s changed", async (_what, was) => {
    const r = await run({ ...same, results: [{ ...result, ...was }] });
    expect(r.resultsChanged).toEqual(["2026-10-10 v Baldock Town 4-2"]);
    expect(r.resultsDetail).toHaveLength(1);
  });

  it("reports a new result, a new table and moved player numbers", async () => {
    const r = await run({ players: [player(6)] });
    expect(r.resultsChanged).toHaveLength(1);
    expect(r.tableNew).toBe(true);
    expect(r.playersChanged).toEqual(["Alan Kane"]);
  });
});
