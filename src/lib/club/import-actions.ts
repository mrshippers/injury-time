"use server";

/**
 * Bring the league in from a picture. Two steps, so nothing is written that
 * the manager has not seen:
 *
 *   1. readScreenshotAction: Claude reads the screenshot; the pure checks in
 *      ./screenshot.ts turn it into a preview, with anything odd spelled out.
 *   2. saveScreenshotAction: the manager confirms; the read is checked again
 *      on the server (the client's copy is never trusted on its own) and written
 *      with the signed-in user's client, so the database's own rules decide.
 *
 * A table is dated and added; games only ever add to the diary, never remove.
 */
import { revalidatePath } from "next/cache";

import { askStructured } from "@/lib/ai/claude";
import { ScreenshotReadSchema, type ScreenshotRead } from "@/lib/ai/schemas";
import { progressFrom } from "@/lib/league";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

import { checkTable, gamesForClub, newFixturesOnly } from "./screenshot";

export type ImportPreview =
  | { ok: false; message: string }
  | {
      ok: true;
      read: ScreenshotRead;
      kind: "table" | "games";
      asOf: string;
      summary: string;
      warnings: string[];
    };

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
type ImageType = (typeof TYPES)[number];

const londonToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

const READ_SYSTEM = `You read screenshots of English non-league football: league tables and fixture or result lists, from FA Full-Time, league websites, club websites, apps, or photos of a printed sheet.
Copy what is printed, exactly as printed. Never infer, complete or correct a number. Team names as written.
If a column is not shown, use null for it. If the picture is neither a table nor a list of games, or is too unclear to read with confidence, say kind "unreadable" and leave both lists empty.`;

async function staffOnly() {
  const viewer = await getViewer();
  if (viewer.readOnly || (viewer.guest && viewer.club.season_source !== "manual")) {
    return { viewer, refusal: `${viewer.club.name} is a real club shown from its public data; its league is not brought in here` };
  }
  if (!viewer.guest && viewer.role !== "manager" && viewer.role !== "coach") return { viewer, refusal: "only the manager or a coach brings the league in" };
  return { viewer, refusal: null };
}

function preview(read: ScreenshotRead, clubName: string, today: string): ImportPreview {
  const asOf = read.as_of && /^\d{4}-\d{2}-\d{2}$/.test(read.as_of) && read.as_of <= today ? read.as_of : today;
  if (read.kind === "table") {
    const t = checkTable(read.table, clubName, asOf);
    if (!t.ok) return { ok: false, message: t.error };
    const us = t.standings.find((s) => s.is_us)!;
    return { ok: true, read, kind: "table", asOf, summary: `${t.standings.length} teams, ${clubName} ${ordinal(us.position)} on ${us.points} points`, warnings: t.warnings };
  }
  if (read.kind === "games") {
    const g = gamesForClub(read.games, clubName, today);
    if (g.error) return { ok: false, message: g.error };
    if (!g.results.length && !g.fixtures.length) return { ok: false, message: g.warnings[0] ?? "No usable games in that picture." };
    const parts = [g.fixtures.length && `${g.fixtures.length} fixture${g.fixtures.length === 1 ? "" : "s"}`, g.results.length && `${g.results.length} result${g.results.length === 1 ? "" : "s"}`].filter(Boolean);
    return { ok: true, read, kind: "games", asOf, summary: parts.join(" and "), warnings: g.warnings };
  }
  return { ok: false, message: "That picture could not be read as a table or a fixture list. Try a sharper screenshot." };
}

const ordinal = (n: number): string => {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
};

export async function readScreenshotAction(form: FormData): Promise<ImportPreview> {
  const { viewer, refusal } = await staffOnly();
  if (refusal) return { ok: false, message: refusal };

  const file = form.get("picture");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "choose a screenshot first" };
  if (file.size > MAX_BYTES) return { ok: false, message: "that picture is over 5 MB; a screenshot is usually well under" };
  if (!TYPES.includes(file.type as ImageType)) return { ok: false, message: "use a PNG, JPEG, WebP or GIF screenshot" };

  const today = londonToday();
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  const res = await askStructured({
    system: READ_SYSTEM,
    user: `The club is ${viewer.club.name}. Today is ${today}, so the season runs ${seasonOf(today)}. Read the picture.`,
    schema: ScreenshotReadSchema,
    images: [{ mediaType: file.type as ImageType, data }],
    effort: "low",
  });
  if (!res.ok) return { ok: false, message: res.error };
  return preview(res.value, viewer.club.name, today);
}

const seasonOf = (today: string) => {
  const y = Number(today.slice(0, 4));
  return Number(today.slice(5, 7)) >= 7 ? `July ${y} to June ${y + 1}` : `July ${y - 1} to June ${y}`;
};

export async function saveScreenshotAction(read: ScreenshotRead): Promise<{ ok: boolean; message: string }> {
  const { viewer, refusal } = await staffOnly();
  if (refusal) return { ok: false, message: refusal };
  const parsed = ScreenshotReadSchema.safeParse(read);
  if (!parsed.success) return { ok: false, message: "that read did not come through intact; read the picture again" };

  const today = londonToday();
  const again = preview(parsed.data, viewer.club.name, today);
  if (!again.ok) return again;
  const cid = viewer.club.id;
  const supabase = await createClient();

  if (again.kind === "table") {
    const t = checkTable(parsed.data.table, viewer.club.name, again.asOf);
    if (!t.ok) return { ok: false, message: t.error };
    const { error } = await supabase.from("league_standings").upsert(
      t.standings.map((s) => ({ ...s, club_id: cid })),
      { onConflict: "club_id,as_of,team" },
    );
    if (error) return { ok: false, message: error.message };
    revalidatePath("/", "layout");
    return { ok: true, message: `table saved, as of ${again.asOf}` };
  }

  const g = gamesForClub(parsed.data.games, viewer.club.name, today);
  const [fx, rs] = await Promise.all([
    supabase.from("fixtures").select("match_date, opponent").eq("club_id", cid),
    supabase.from("results").select("match_date, opponent").eq("club_id", cid),
  ]);
  if (fx.error || rs.error) return { ok: false, message: (fx.error ?? rs.error)!.message };

  // a result already in the app was typed by someone who was there: a picture never overwrites it
  const newResults = newFixturesOnly(rs.data ?? [], g.results);
  const newFixtures = newFixturesOnly(fx.data ?? [], g.fixtures);
  if (newFixtures.length) {
    const { error } = await supabase.from("fixtures").insert(newFixtures.map((f) => ({ ...f, club_id: cid })));
    if (error) return { ok: false, message: error.message };
  }
  if (newResults.length) {
    const { error } = await supabase.from("results").insert(newResults.map((r) => ({ ...r, club_id: cid })));
    if (error) return { ok: false, message: error.message };
    const { data: all, error: aErr } = await supabase.from("results").select("*").eq("club_id", cid);
    if (aErr) return { ok: false, message: aErr.message };
    const progress = progressFrom(all ?? [], null);
    if (progress.length) {
      const { error: pErr } = await supabase.from("league_progress").upsert(progress.map((p) => ({ ...p, club_id: cid })), { onConflict: "club_id,match_no" });
      if (pErr) return { ok: false, message: pErr.message };
    }
  }
  revalidatePath("/", "layout");
  const kept = g.fixtures.length - newFixtures.length + (g.results.length - newResults.length);
  return { ok: true, message: `added ${newFixtures.length} fixture${newFixtures.length === 1 ? "" : "s"} and ${newResults.length} result${newResults.length === 1 ? "" : "s"}${kept ? `; ${kept} already in the app, left as they were` : ""}` };
}
