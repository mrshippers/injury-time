"use client";

/**
 * Bring the league in from a picture: a screenshot of the table or the fixture
 * list, from wherever the manager already looks. Read first, shown back, saved
 * only on confirm. Nothing is written from a read the manager has not seen.
 */
import { useRef, useState, useTransition } from "react";

import { readScreenshotAction, saveScreenshotAction, type ImportPreview } from "@/lib/club/import-actions";

const LABEL = "text-[11px] tracking-[0.12em] uppercase text-ink-dim";
const PRIMARY =
  "pressable h-10 rounded-[2px] bg-mint px-4 text-[12px] font-bold uppercase tracking-[0.12em] text-mint-ink disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint";
const GHOST =
  "pressable h-10 rounded-[2px] border border-line-strong bg-pitch px-3 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-dim hover:text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint";

export function ScreenshotImport({ allowed, reason }: { allowed: boolean; reason: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  const pick = (file: File | undefined) => {
    if (!file) return;
    setDone(null);
    const form = new FormData();
    form.set("picture", file);
    start(async () => setRead(await readScreenshotAction(form)));
  };

  const reset = () => {
    setRead(null);
    if (input.current) input.current.value = "";
  };

  return (
    <div className="mt-4">
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>screenshot of the table or the fixtures</span>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          disabled={!allowed || pending}
          onChange={(e) => pick(e.target.files?.[0])}
          className="text-[13px] text-ink-dim file:pressable file:mr-3 file:h-10 file:rounded-[2px] file:border file:border-line-strong file:bg-pitch file:px-3 file:text-[12px] file:font-semibold file:uppercase file:tracking-[0.1em] file:text-ink"
        />
      </label>

      {pending && !read ? <p role="status" className="mt-3 text-[13px] text-ink-dim">reading the picture</p> : null}

      {read && !read.ok ? (
        <p role="status" className="mt-3 text-[13px] text-doubt">
          <span className="num mr-2 text-[11px] tracking-[0.12em] uppercase">not read</span>
          {read.message}
        </p>
      ) : null}

      {read && read.ok ? (
        <div className="mt-4 border-t border-line pt-4" aria-label="what the picture says">
          <p className="text-[15px] text-ink">
            <span className="num mr-2 text-[11px] tracking-[0.12em] uppercase text-gold">{read.kind === "table" ? "table" : "games"}</span>
            {read.summary}
            {read.kind === "table" ? <span className="text-ink-dim">, as of {read.asOf}</span> : null}
          </p>
          {read.warnings.length ? (
            <ul className="mt-2 text-[13px] text-doubt">
              {read.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
          <p className="mt-2 max-w-[64ch] text-[13px] text-ink-dim">
            {read.kind === "table"
              ? "Saved as the table for that date. Earlier tables are kept."
              : "Only games not already in the app are added. Nothing is removed, and a result someone typed is never overwritten."}
          </p>
          <div className="mt-3 flex gap-3">
            <button
              type="button"
              className={PRIMARY}
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await saveScreenshotAction(read.read);
                  setDone(res);
                  if (res.ok) reset();
                })
              }
            >
              {pending ? "saving" : "looks right, save it"}
            </button>
            <button type="button" className={GHOST} disabled={pending} onClick={reset}>
              not right
            </button>
          </div>
        </div>
      ) : null}

      {done ? (
        <p role="status" className={`mt-3 text-[13px] ${done.ok ? "text-ink" : "text-doubt"}`}>
          <span className="num mr-2 text-[11px] tracking-[0.12em] uppercase">{done.ok ? "done" : "not done"}</span>
          {done.message}
        </p>
      ) : null}
      {!allowed && reason ? <p className="mt-3 text-[13px] text-ink-dim">{reason}</p> : null}
    </div>
  );
}
