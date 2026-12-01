import Link from "next/link";
import Countdown from "@/components/Countdown";
import HeroTrace from "@/components/HeroTrace";
import InstagramCoverflow from "@/components/InstagramCoverflow";
import ModulesGrid from "@/components/ModulesGrid";
import NewsFeed from "@/components/NewsFeed";
import SectionHead from "@/components/SectionHead";
import StandingsTable from "@/components/StandingsTable";
import { daysUntil, raceDay } from "@/lib/format";
import { getSeasonOverview, type DataSource } from "@/lib/f1";
import { getInstagramPosts, instagramHandle, instagramUrl } from "@/lib/instagram";
import { teamColour, teamName } from "@/lib/teams";

export const revalidate = 300;

const SOURCE_LABELS: Record<string, string> = {
  standings: "Standings",
  constructors: "Constructors",
  schedule: "Calendar",
  results: "Last result",
};

function sourceText(key: string, source: DataSource, snapshotDay: string): string {
  const label = SOURCE_LABELS[key] ?? key;
  if (source === "openf1") return `${label} from OpenF1`;
  if (source === "archive") return `${label} from the last good read`;
  if (source === "snapshot") return `${label} from the ${snapshotDay} snapshot`;
  return `${label} unavailable`;
}

export default async function HomePage() {
  const overview = await getSeasonOverview();
  const igPosts = await getInstagramPosts();
  const { standings, constructors, nextRace, lastRace, lastPodium, schedule, season } = overview;
  const leader = standings[0];
  const rival = standings[1];
  const gap = leader && rival ? leader.points - rival.points : 0;
  const remaining = schedule.length - overview.completedRounds;
  const clinched = gap > remaining * 25;
  const maxConstructorPoints = Math.max(1, ...constructors.map((entry) => entry.points));
  const degraded = (Object.entries(overview.sources) as Array<[string, DataSource]>).filter(
    ([, source]) => source !== "live",
  );
  const snapshotDay = new Date(overview.snapshotAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
  const degradedNote = degraded
    .map(([key, source]) => sourceText(key, source, snapshotDay))
    .join(" · ");

  return (
    <>
      <section className="hero">
        <HeroTrace />
        <div className="shell hero-feed">
          <div className="hero-topline">
            <p className="hero-kicker mono">
              <span className="slash">///</span> The paddock desk · {season} season · round{" "}
              {overview.completedRounds} of {schedule.length}
            </p>
            <a
              className="text-link mono hero-follow"
              href={instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              @{instagramHandle} ↗
            </a>
          </div>
          <h1 className="sr-only">Brewing Paddock — F1, brewed strong</h1>
          <InstagramCoverflow
            posts={igPosts}
            handle={instagramHandle}
            url={instagramUrl}
            variant="hero"
          />
          <div className="hero-actions">
            <Link className="btn btn-primary" href="/news">
              Read the wire
            </Link>
            <Link className="btn btn-ghost" href="/telemetry">
              Open telemetry
            </Link>
          </div>

          {nextRace ? (
            <div className="next-strip">
              <span className="mono kicker-red">Next</span>
              <span className="next-strip-race">{nextRace.raceName.replace(" Grand Prix", "")}</span>
              <span className="mono next-strip-meta">{raceDay(nextRace.date)}</span>
              <Countdown date={nextRace.date} variant="inline" />
              <Link className="mono text-link" href={`/race/${nextRace.round}`}>
                Weekend so far ↗
              </Link>
              <span className="mono next-strip-meta next-strip-out">
                {daysUntil(nextRace.date)} days out
              </span>
            </div>
          ) : (
            <div className="next-strip">
              <span className="mono kicker-red">Season complete</span>
              <span className="mono next-strip-meta">The calendar is done, the archive is open</span>
            </div>
          )}
        </div>
      </section>

      <section className="section" id="wire">
        <div className="shell">
          <SectionHead index="01" title="The wire" kicker="Aggregated headlines">
            <Link className="text-link mono" href="/news">
              All stories ↗
            </Link>
          </SectionHead>
          <NewsFeed />
        </div>
      </section>

      <section className="section" id="championship">
        <div className="shell">
          <SectionHead index="02" title="The championship" kicker={`Drivers · after round ${overview.completedRounds}`}>
            <div className="head-meta">
              <span
                className={`source-tag ${degraded.length === 0 ? "live" : "snapshot"}`}
                title={degraded.length === 0 ? "Every panel answered live" : degradedNote}
              >
                <span className="live-dot" aria-hidden="true" />
                {degraded.length === 0
                  ? "Live feed"
                  : degraded.some(([, source]) => source === "snapshot")
                    ? "Cached snapshot"
                    : "Second source"}
              </span>
              {lastRace ? (
                <Link className="text-link mono" href={`/race/${lastRace.round}`}>
                  Last race debrief ↗
                </Link>
              ) : null}
            </div>
          </SectionHead>

          {degraded.length > 0 ? (
            <p className="data-note mono">
              Jolpica is throttling this Worker — {degradedNote}. These panels are complete but
              not live; the badge above names every fallback.
            </p>
          ) : null}

          {leader ? (
            <div className="champ-banner">
              <div className="champ-banner-main">
                <span className="champ-flag" style={{ background: teamColour(leader.constructor.constructorId) }} />
                <div>
                  <p className="mono kicker-red">{clinched ? "World champion" : "Championship leader"}</p>
                  <h3 className="champ-name">
                    {leader.driver.givenName} {leader.driver.familyName}
                  </h3>
                </div>
              </div>
              <div className="champ-banner-stats">
                <div>
                  <span className="mono label">Points</span>
                  <strong className="mono">{leader.points}</strong>
                </div>
                <div>
                  <span className="mono label">Gap</span>
                  <strong className="mono">+{gap}</strong>
                </div>
                <div>
                  <span className="mono label">Wins</span>
                  <strong className="mono">{leader.wins}</strong>
                </div>
                <div>
                  <span className="mono label">Team</span>
                  <strong>{teamName(leader.constructor.constructorId)}</strong>
                </div>
              </div>
              <p className="champ-banner-note">
                {clinched
                  ? remaining > 0
                    ? `The title is settled — ${leader.driver.familyName} has already won the ${season} drivers' championship, with ${remaining} round${remaining === 1 ? "" : "s"} left and a gap of ${gap} no one can close.`
                    : `The title is settled — ${leader.driver.familyName} is the ${season} drivers' champion, finishing ${gap} points clear.`
                  : `${remaining * 25} points remain — the fight is live.`}
              </p>
            </div>
          ) : null}

          <div className="split">
            <div className="panel panel-table">
              <StandingsTable standings={standings} scrollable={standings.length > 12} />
            </div>
            <aside className="champ-aside">
              <div className="panel constructors">
                <div className="panel-head">
                  <h3>Constructors</h3>
                  <span className="mono">after R{overview.completedRounds}</span>
                </div>
                {constructors.slice(0, 8).map((entry) => (
                  <div className="constructor-row" key={entry.constructor.constructorId}>
                    <span className="mono pos">{entry.position}</span>
                    <span className="constructor-name">
                      {teamName(entry.constructor.constructorId, entry.constructor.name)}
                    </span>
                    <span className="constructor-bar">
                      <span
                        style={{
                          width: `${Math.max(3, (entry.points / maxConstructorPoints) * 100)}%`,
                          background: teamColour(entry.constructor.constructorId),
                        }}
                      />
                    </span>
                    <span className="mono pts">{entry.points}</span>
                  </div>
                ))}
              </div>

              {lastRace ? (
                <Link className="panel debrief-teaser" href={`/race/${lastRace.round}`}>
                  <span className="mono kicker-red">Auto debrief</span>
                  <h3>{lastRace.raceName.replace(" Grand Prix", "")} · the read</h3>
                  <p>
                    {lastPodium[0]
                      ? `${lastPodium[0].Driver.familyName} took it from P${lastPodium[0].grid}. The generated report covers the margin, the stops and the drives that mattered.`
                      : "The generated report covers the margin, the stops and the drives that mattered."}
                  </p>
                  <span className="mono text-link">Read the debrief ↗</span>
                </Link>
              ) : null}
            </aside>
          </div>
        </div>
      </section>

      <section className="section" id="tools">
        <div className="shell">
          <SectionHead index="03" title="The pit wall" kicker="Two free · two on the pass">
            <span className="mono section-note">Modelled on live season data</span>
          </SectionHead>
          <ModulesGrid latestRound={lastRace ? Number(lastRace.round) : undefined} />
        </div>
      </section>

    </>
  );
}
