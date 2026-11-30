"use client";

import { useEffect, useState } from "react";
import AiReadText from "@/components/AiReadText";
import PaywallGate from "@/components/PaywallGate";
import type { AiRead } from "@/lib/ai";
import type { StrategyForecast } from "@/lib/strategy-forecast";

const COMPOUND_NAME: Record<string, string> = {
  soft: "Soft",
  medium: "Medium",
  hard: "Hard",
  inter: "Inter",
  wet: "Wet",
};

function day(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** The plan cards the pass withholds, drawn blank so the blurred sheet still reads as a sheet. */
function LockedPlans() {
  return (
    <div className="forecast-plans paywall-plans">
      {[2, 3, 4].map((rank) => (
        <div className="plan-card" key={rank}>
          <div className="plan-top">
            <span className="mono plan-rank">{String(rank).padStart(2, "0")}</span>
            <h3 className="plan-label">————</h3>
            <span className="mono plan-prob">—%</span>
          </div>
          <div className="prob-bar" aria-hidden="true">
            <span style={{ width: `${44 - rank * 6}%` }} />
          </div>
          <div className="plan-stints" aria-hidden="true">
            <span className="plan-stint cmp-medium">
              <span className="mono">M</span>Medium
            </span>
            <span className="plan-stint cmp-hard">
              <span className="mono">H</span>Hard
            </span>
          </div>
          <div className="plan-meta mono">
            <span>Pit L—</span>
            <span className="risk-dot risk-medium">medium risk</span>
            <span>+—s</span>
          </div>
          <p className="plan-note">——————————</p>
        </div>
      ))}
    </div>
  );
}

/**
 * Pre-weekend plan forecast: what the stint model thinks each team will do on
 * Sunday, before a single lap has been run. The percentages come from pricing
 * every sensible plan under several weather and safety-car scenarios.
 */
export default function StrategyForecastPanel({ locked = false }: { locked?: boolean }) {
  const [forecast, setForecast] = useState<StrategyForecast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [read, setRead] = useState<AiRead | null>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    // The same URL answers differently for a pass holder: never reuse a cached copy.
    fetch("/api/strategy/forecast", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("The forecast is unavailable.");
        return res.json() as Promise<StrategyForecast>;
      })
      .then((data) => alive && setForecast(data))
      .catch((err: Error) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, []);

  const askDesk = async () => {
    if (!forecast) return;
    setReading(true);
    setReadError(null);
    try {
      const res = await fetch("/api/ai/strategy/forecast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ round: forecast.race.round }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "The desk is offline.");
      }
      const data = (await res.json()) as { read: AiRead };
      setRead(data.read);
    } catch (err) {
      setReadError((err as Error).message);
    } finally {
      setReading(false);
    }
  };

  if (error) {
    return (
      <div className="panel empty-state">
        <p className="mono kicker-red">FORECAST OFFLINE</p>
        <h3>The calendar did not answer.</h3>
        <p>{error}</p>
      </div>
    );
  }

  if (!forecast) {
    return (
      <div className="panel forecast-loading">
        <div className="sk-line w40" />
        <div className="sk-line w80" />
        <p className="mono">Pricing every race plan…</p>
      </div>
    );
  }

  const { race, plans } = forecast;

  return (
    <section className="forecast">
      <div className="forecast-head">
        <div>
          <p className="mono kicker-red">
            Round {race.round} · {day(race.date)}
          </p>
          <h2 className="forecast-title">{race.name.replace(" Grand Prix", "")}</h2>
          <p className="mono forecast-sub">
            {race.circuitName} · {race.laps} laps · {race.country}
          </p>
        </div>
        <div className="forecast-method">
          <span className="mono">Most likely plan</span>
          <strong>{forecast.call.split(".")[0]}.</strong>
          <span className="mono forecast-scenarios">{forecast.scenarios} scenarios priced</span>
        </div>
      </div>

      <div className="forecast-plans">
        {(locked ? plans.slice(0, 1) : plans).map((plan, index) => (
          <article key={plan.id} className={`plan-card${index === 0 ? " is-favourite" : ""}`}>
            <div className="plan-top">
              <span className="mono plan-rank">{String(index + 1).padStart(2, "0")}</span>
              <h3 className="plan-label">{plan.label}</h3>
              <span className="mono plan-prob">{Math.round(plan.probability * 100)}%</span>
            </div>
            <div className="prob-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(2, plan.probability * 100)}%` }} />
            </div>
            <div className="plan-stints" aria-hidden="true">
              {plan.compounds.map((compound, i) => (
                <span key={`${compound}-${i}`} className={`plan-stint cmp-${compound}`}>
                  <span className="mono">{compound[0].toUpperCase()}</span>
                  {COMPOUND_NAME[compound]}
                </span>
              ))}
            </div>
            <div className="plan-meta mono">
              <span>{plan.stops === 0 ? "No stop" : `Pit L${plan.pitLaps.join(" / ")}`}</span>
              <span className={`risk-dot risk-${plan.risk}`}>{plan.risk} risk</span>
              <span>{plan.delta < 0.05 ? "fastest projection" : `+${plan.delta.toFixed(1)}s`}</span>
            </div>
            {plan.notes[0] ? <p className="plan-note">{plan.notes[0]}</p> : null}
          </article>
        ))}
      </div>

      <PaywallGate
        active={locked}
        title="Three more plans, and the desk's read"
        copy="The full sheet prices every compound and stop count for the weekend, with the desk's written read and the assumptions behind the call. Only the leading plan stays public."
      >
        {locked ? <LockedPlans /> : null}
        <div className="forecast-body">
          <div className="panel ai-panel">
          <div className="panel-head">
            <h3>The desk&apos;s read</h3>
            <span className={`mono ai-tag${read?.source === "ai" ? " is-live" : ""}`}>
              {read?.source === "ai" ? `AI · ${read.model}` : "model only"}
            </span>
          </div>
          <AiReadText
            text={
              read
                ? read.text
                : "Ask for the pre-weekend read: why the model likes the front-running plan, what the alternatives give up, and the one race event that would flip it."
            }
          />
          {readError ? <p className="ai-error mono">{readError}</p> : null}
          <button type="button" className="btn btn-ghost ai-btn" onClick={askDesk} disabled={reading}>
            {reading ? "Reading the forecast…" : read ? "Read it again" : "Ask the desk"}
          </button>
        </div>

        <div className="panel forecast-assumptions">
          <div className="panel-head">
            <h3>What is priced in</h3>
            <span className="mono">no black box</span>
          </div>
          <ul>
            {forecast.assumptions.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        </div>
      </PaywallGate>
    </section>
  );
}
