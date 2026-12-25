/** The shapes the analyst answers in. Kept out of the "use server" actions file, which may only export functions. */
import { z } from "zod";

export const ReportSchema = z.object({
  headline: z.string().describe("a club-website headline, under 10 words, no clickbait"),
  report: z.string().describe("the write-up: 3 short paragraphs, the facts given, nothing invented"),
  social: z.string().describe("one post for the club's socials, under 240 characters, score first, scorers named"),
});
export type MatchReport = z.infer<typeof ReportSchema>;

export const AnswerSchema = z.object({
  answer: z.string().describe("the answer in 1-3 sentences, plain football language"),
  figures: z.array(z.object({ label: z.string(), value: z.string() })).describe("the 2-4 numbers the answer rests on"),
  can_answer: z.boolean().describe("false when the data doesn't hold what the question needs"),
});
export type No2Answer = z.infer<typeof AnswerSchema>;

export const NudgeSchema = z.object({ message: z.string().describe("the group-chat message, under 320 characters") });

/** What a screenshot of a league table or a fixture list says, read as it is printed. Nothing inferred. */
export const ScreenshotReadSchema = z.object({
  kind: z.enum(["table", "games", "unreadable"]).describe("table: a league table; games: fixtures and/or results; unreadable: neither, or too blurred to read"),
  as_of: z.string().nullable().describe("the date the table is up to, YYYY-MM-DD, only if printed in the picture"),
  table: z
    .array(
      z.object({
        position: z.number().int(),
        team: z.string(),
        played: z.number().int(),
        won: z.number().int(),
        drawn: z.number().int(),
        lost: z.number().int(),
        gf: z.number().int().nullable().describe("goals for, null if the column is not shown"),
        ga: z.number().int().nullable().describe("goals against, null if the column is not shown"),
        gd: z.number().int().nullable().describe("goal difference, null if the column is not shown"),
        points: z.number().int(),
      }),
    )
    .describe("every row of the table, in order; empty unless kind is table"),
  games: z
    .array(
      z.object({
        date: z.string().nullable().describe("YYYY-MM-DD; use the season the user names to fill a missing year; null if no date is shown"),
        kickoff: z.string().nullable().describe("HH:MM 24-hour, null if not shown"),
        home: z.string(),
        away: z.string(),
        home_score: z.number().int().nullable().describe("null if not played yet"),
        away_score: z.number().int().nullable().describe("null if not played yet"),
        competition: z.string().nullable(),
      }),
    )
    .describe("every game in the picture; empty unless kind is games"),
});
export type ScreenshotRead = z.infer<typeof ScreenshotReadSchema>;
