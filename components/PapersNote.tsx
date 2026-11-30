import Link from "next/link";
import { getSeasonOverview } from "@/lib/f1";
import { REPORTS, eventDocuments, watchDocuments } from "@/lib/fia-reports";

/** `Abu Dhabi Grand Prix` and `Abu Dhabi` name the same event. */
function eventKey(name: string): string {
  return name.toLowerCase().replace(/\s+grand prix$/, "").trim();
}

/**
 * A one-line pointer from the strategist to the FIA paper trail. The papers
 * annotate the race; they are deliberately not an input to the forecast numbers.
 *
 * The saved batch belongs to one event. Once that weekend is over it must not
 * sit above the next race's forecast — Qatar's paperwork is not Abu Dhabi's.
 */
export default async function PapersNote() {
  const overview = await getSeasonOverview().catch(() => null);
  const next = overview?.nextRace ?? null;
  const event = REPORTS.event;
  if (!next || !event) return null;
  const sameEvent =
    event.round === Number(next.round) ||
    (eventKey(event.raceName) !== "" && eventKey(event.raceName) === eventKey(next.raceName));
  if (!sameEvent) return null;

  const docs = eventDocuments();
  if (docs.length === 0) return null;
  const top = watchDocuments(1)[0] ?? docs[0];

  return (
    <Link href="/papers" className="papers-strip">
      <span className="mono papers-strip-label">FIA papers · {docs.length}</span>
      <span className="papers-strip-title">
        {top.teamLabel ? `${top.teamLabel}: ` : ""}
        {top.title}
      </span>
      <span className="mono papers-strip-more">Read the papers →</span>
    </Link>
  );
}
