import { BoardSummary } from "@/components/club/board-summary";
import { ClubStop } from "@/components/club/crest";
import { todayISO } from "@/lib/data";
import { FeedKeyForm, ResultForm, type Awaiting } from "@/components/club/club-forms";
import { FeedSquad } from "@/components/club/feed-squad";
import { ScreenshotImport } from "@/components/club/screenshot-import";
import { ClubProfileForm, SeasonSetupForm, StaffBooks } from "@/components/club/board-forms";
import { listMembers, type MemberRow } from "@/lib/club/members";
import type { ClubStaff } from "@/lib/types";
import { StaffInvites, type InviteRow } from "@/components/club/staff-invites";
import { TrainingSchedule } from "@/components/club/training-schedule";
import { loadTraining } from "@/lib/club/training-data";
import { longDate } from "@/components/squad/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/viewer";

export const dynamic = "force-dynamic";

export const metadata = { title: "the board - injury time." };

/**
 * The board: the club as it names itself, the season and where it comes from
 * (the club's own league-feed key, or the staff typing the result), and the
 * staff on the books. Injury Time holds no feed key of its own; each club
 * brings the free one Football Web Pages gives non-league clubs.
 */
const feedAllowedFor = (v: Awaited<ReturnType<typeof getViewer>>) => !v.guest && !v.club.is_demo && v.role === "manager";

export default async function ClubPage({ searchParams }: { searchParams: Promise<{ game?: string }> }) {
  const { game } = await searchParams;
  const viewer = await getViewer();
  const club = viewer.club;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());

  // existence only: the key itself never leaves the server
  let feed: { last_sync_at: string | null; last_sync_note: string | null } | null = null;
  if (!viewer.guest && !club.is_demo && viewer.role === "manager") {
    const { data } = await createAdminClient().from("club_feed_keys").select("last_sync_at, last_sync_note").eq("club_id", club.id).maybeSingle();
    feed = data;
  }

  const supabase = await createClient();
  const { data: results } = await supabase
    .from("results")
    .select("match_date, opponent, venue, goals_for, goals_against, competition, source")
    .eq("club_id", club.id)
    .order("match_date", { ascending: false })
    .limit(6);

  // games already played with no score in yet: the result form opens on the latest of them
  const since = new Date(Date.parse(today) - 21 * 86_400_000).toISOString().slice(0, 10);
  const [{ data: pastFixtures }, { data: scored }] = await Promise.all([
    supabase.from("fixtures").select("match_date, opponent, venue, competition").eq("club_id", club.id).gte("match_date", since).lte("match_date", today).order("match_date", { ascending: false }),
    supabase.from("results").select("match_date, opponent").eq("club_id", club.id).gte("match_date", since),
  ]);
  const have = new Set((scored ?? []).map((r) => `${r.match_date}|${r.opponent}`));
  const unscored = (pastFixtures ?? []).filter((f) => !have.has(`${f.match_date}|${f.opponent}`)) as Awaiting[];
  // the score prompt opens on its own game (?game=YYYY-MM-DD), so the form starts there
  const asked = game ? unscored.findIndex((f) => f.match_date === game) : -1;
  const awaiting = (asked > 0 ? [unscored[asked], ...unscored.filter((_, i) => i !== asked)] : unscored).slice(0, 4);

  // the manager's own links out, newest first (0015: RLS shows them to the manager only)
  let invites: InviteRow[] = [];
  if (feedAllowedFor(viewer)) {
    const { data } = await supabase.from("staff_invites").select("role, created_at, expires_at, used_at").eq("club_id", club.id).order("created_at", { ascending: false }).limit(10);
    invites = (data ?? []) as InviteRow[];
  }

  // the staff on the books, and the logins with no name yet (manager only: it reads with the admin client)
  const { data: staffRows } = await supabase.from("club_staff").select("*").eq("club_id", club.id).order("joined_on", { ascending: true });
  const staff = (staffRows ?? []) as ClubStaff[];
  const boardAllowed = (club.is_demo && club.demo_writable && !viewer.readOnly) || (!viewer.guest && viewer.role === "manager");
  const boardReason = boardAllowed ? null : club.is_demo ? "This club is read-only." : "Only the club's manager changes this.";
  let members: MemberRow[] = [];
  if (!viewer.guest && viewer.role === "manager") members = await listMembers(club.id);

  const { schedule } = await loadTraining(supabase, club.id);

  const feedAllowed = feedAllowedFor(viewer);
  const feedReason = club.is_demo
    ? "The club's manager connects the league feed."
    : viewer.role !== "manager"
      ? "Only the club's manager connects the league feed."
      : null;
  const resultAllowed = viewer.guest ? !viewer.readOnly && club.season_source === "manual" : viewer.role === "manager" || viewer.role === "coach";
  const resultReason = viewer.guest && club.season_source !== "manual"
    ? "Results come from the league feed."
    : !resultAllowed
      ? "The manager or a coach enters results."
      : null;

  return (
    <main className="mx-auto w-full max-w-[1000px] flex-1 px-4 py-7 sm:px-8 sm:py-9">
      <header>
        <p className="annot">{"// the board"}</p>
        <h1 className="display mt-2 text-4xl sm:text-5xl">
          {club.name}
          <ClubStop team={club.name} />
        </h1>
        <BoardSummary clubId={club.id} asOf={todayISO()} />
      </header>

      <section aria-labelledby="club-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="club-h">{"// the club"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">As it names itself</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          Club name, league and division, ground and colours. Used on the home page and the review.
        </p>
        <ClubProfileForm
          values={{ name: club.name, league: club.league, division: club.division ?? "", ground: club.ground ?? "", founded: club.founded ? String(club.founded) : "", home: club.colours?.home ?? "", away: club.colours?.away ?? "" }}
          allowed={boardAllowed}
          reason={boardReason}
        />
      </section>

      <section aria-labelledby="season-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="season-h">{"// the season"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">Which season, and how the side opens</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          The season the review covers, and the default formation for the starting XI.
        </p>
        <SeasonSetupForm season={club.season ?? ""} defaultFormation={club.settings?.default_formation ?? "4-2-3-1"} allowed={boardAllowed} reason={boardReason} />
      </section>

      <section aria-labelledby="training-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="training-h">{"// training"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">Weekly training nights</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          Set the nights you train. Each one waits on the log screen once it has ended, ready to confirm in one tap. Nothing counts toward workload until it is confirmed.
        </p>
        <TrainingSchedule schedule={schedule} allowed={boardAllowed} reason={boardReason} today={today} />
      </section>

      <section aria-labelledby="picture-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="picture-h">{"// the league, from a picture"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">Screenshot it, we read it</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          The fixture list once a season, the table whenever you look at it. From Full-Time, the league site or the group chat. You see what was read before anything is saved.
        </p>
        <ScreenshotImport allowed={resultAllowed} reason={resultReason} />
      </section>

      <section aria-labelledby="feed-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="feed-h">{"// the league feed"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">Your club&apos;s own key, not ours</h2>
        <ol className="mt-3 flex max-w-[64ch] flex-col gap-2 text-[14px] leading-relaxed text-ink-dim">
          <li>
            <span className="num mr-2 text-gold">01</span>Football Web Pages provides non-league clubs a free API key. The club secretary requests it at footballwebpages.co.uk.
          </li>
          <li>
            <span className="num mr-2 text-gold">02</span>Paste it here with the team ID from your club&apos;s page address. It is verified with a test sync before saving and is not shown again.
          </li>
          <li>
            <span className="num mr-2 text-gold">03</span>Fixtures, results and the table then sync daily at 06:15. Without a key, enter results below.
          </li>
        </ol>
        {feed ? (
          <p className="num mt-4 text-[12px] text-ink-dim">
            connected · last sync {feed.last_sync_at ? longDate(feed.last_sync_at.slice(0, 10)) : "never"} · {feed.last_sync_note ?? ""}
          </p>
        ) : null}
        <FeedKeyForm connected={!!feed} allowed={feedAllowed} reason={feedReason} />
      </section>

      <section aria-labelledby="feed-squad-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="feed-squad-h">{"// the squad from the feed"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">The league&apos;s list, not your typing</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          Imports every name on the league&apos;s appearance list. Existing squad members are unchanged. Near matches wait for you to confirm. The feed has no shirt numbers; add them yourself.
        </p>
        <FeedSquad allowed={feedAllowed && !!feed} reason={feedAllowed && !feed ? "Connect the league feed above first." : feedReason} />
      </section>

      <section aria-labelledby="staff-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="staff-h">{"// the staff"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">Who is on the books</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          Manager, coaches, medical and other staff, each with a title and start date. The review reads time in post from here. A login without a name stays listed until you add one.
        </p>
        <StaffBooks staff={staff} members={members} allowed={boardAllowed} reason={boardReason} today={today} />
        <h3 className="mt-8 text-[16px] font-semibold text-ink">Bring your coaches and physio in</h3>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          One link per person. Coaches log sessions and post to the squad. Medical staff keep injuries and notes, which only medical staff and the player can read.
        </p>
        <StaffInvites
          allowed={feedAllowed}
          reason={club.is_demo || viewer.role !== "manager" ? "The manager invites staff." : null}
          invites={invites}
          clubName={club.name}
        />
      </section>

      <section aria-labelledby="result-h" className="mt-10 border-t border-line pt-6">
        <p className="annot" id="result-h">{"// enter a result"}</p>
        <h2 className="mt-2 text-[20px] font-semibold text-ink">You were there, so it counts</h2>
        <p className="mt-2 max-w-[64ch] text-[14px] leading-relaxed text-ink-dim">
          Cup ties and friendlies, or every game if there is no feed. The points line and form update from what you enter.
        </p>
        <ResultForm allowed={resultAllowed} reason={resultReason} today={today} awaiting={awaiting} />
        {results?.length ? (
          <ul className="mt-6 border-t border-line" aria-label="latest results">
            {results.map((r) => (
              <li key={`${r.match_date}${r.opponent}`} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 text-[14px]">
                <span className="num w-24 shrink-0 text-[12px] text-ink-dim">{longDate(r.match_date)}</span>
                <span className="min-w-0 flex-1 truncate text-ink">
                  {r.venue === "H" ? "v" : "at"} {r.opponent}
                  <span className="text-ink-dim"> · {r.competition}</span>
                </span>
                <span className="num text-ink">
                  {r.goals_for}-{r.goals_against}
                </span>
                <span className="num w-16 text-right text-[11px] uppercase tracking-[0.1em] text-ink-faint">{({ manual: "entered", fwp: "feed", snapshot: "copy", seed: "demo", screenshot: "picture" } as Record<string, string>)[r.source] ?? r.source}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </main>
  );
}
