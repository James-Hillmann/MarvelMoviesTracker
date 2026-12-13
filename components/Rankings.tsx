"use client";

import { useEffect, useMemo, useState } from "react";
import { toggleHalf, average, formatScore, Rater, ScoreBoard, scoreColor, scoresFor, TakeBoard } from "@/lib/raters";
import { WatchedMap } from "@/lib/stats";
import { displayTitle, Entry } from "@/lib/timeline";

interface Props {
  /** every title that can be rated, in the board's current order */
  entries: Entry[];
  scores: ScoreBoard;
  takes: TakeBoard;
  raters: Rater[];
  rater: Rater | undefined;
  watched: WatchedMap;
  pickRater: (id: string) => void;
  setScore: (id: string, score: number | null) => void;
  onSelect: (entry: Entry) => void;
  onClose: () => void;
}

/** This profile's ranked list: every title by average score, with each person's number beside it. */
export default function Rankings({ entries, scores, takes, raters, rater, watched, pickRater, setScore, onSelect, onClose }: Props) {
  // "crew" = average; otherwise one person's own ranking
  // "rate" = the whole list in watch order with a 1–10 strip on every row
  const [mode, setMode] = useState<"ranked" | "rate">("ranked");
  const [by, setBy] = useState<string>(raters.length > 1 ? "crew" : raters[0]?.id ?? "crew");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  const { ranked, unranked } = useMemo(() => {
    const rows = entries.map((e) => {
      const all = scoresFor(scores, e.id, raters);
      const key = by === "crew" ? average(all) : scores[by]?.[e.id] ?? null;
      return { e, all, avg: average(all), key, takes: raters.filter((p) => takes[e.id]?.[p.id]).length };
    });
    return {
      ranked: rows
        .filter((r) => r.key !== null)
        .sort((a, b) => (b.key as number) - (a.key as number) || b.all.length - a.all.length || a.e.year - b.e.year),
      unranked: rows.filter((r) => r.key === null),
    };
  }, [entries, scores, takes, raters, by]);

  // the walk-through: watched titles you haven't scored yet come first
  const todo = rater ? entries.filter((e) => !scores[rater.id]?.[e.id]) : entries;
  const next = todo.find((e) => watched[e.id]) ?? todo[0];
  const myCount = rater ? entries.length - todo.length : 0;

  const row = (r: (typeof ranked)[number], rank: number | null) => (
    <li key={r.e.id}>
      <button className="rk-row" onClick={() => onSelect(r.e)} style={{ "--aura": r.e.wm.aura } as React.CSSProperties}>
        <span className="rk-rank">{rank ?? "·"}</span>
        <span className="rk-title">
          <span className="rk-name">{displayTitle(r.e)}</span>
          <span className="rk-meta">
            {r.e.year}
            {r.takes ? ` · ${r.takes} comment${r.takes === 1 ? "" : "s"}` : ""}
          </span>
        </span>
        {raters.map((p) => {
          const s = scores[p.id]?.[r.e.id];
          return (
            <span key={p.id} className={`rk-cell ${s ? "" : "empty"} ${by === p.id ? "sorted" : ""}`} style={{ "--aura": p.color } as React.CSSProperties}>
              {s ?? "–"}
            </span>
          );
        })}
        {raters.length > 1 && <span className={`rk-avg ${by === "crew" ? "sorted" : ""}`} style={{ color: r.avg !== null ? scoreColor(r.avg) : undefined }}>
          {r.avg !== null ? formatScore(Math.round(r.avg * 10) / 10) : "–"}
        </span>}
      </button>
    </li>
  );

  return (
    <div className="modal-overlay wr-overlay" onClick={onClose}>
      <div className="modal-card wr-card rk-card" style={{ "--aura": rater?.color ?? "#ffd82a" } as React.CSSProperties} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Rankings">
        <div className="wr-head">
          <div>
            <div className="wr-kicker">
              {ranked.length} of {entries.length} ranked{rater ? ` · ${rater.label} has rated ${myCount}` : ""}
            </div>
            <h2 className="wr-title">RANKINGS</h2>
          </div>
          <button className="wr-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="rk-bar">
          <div className="score-seg" role="group" aria-label="View">
            <button className={mode === "ranked" ? "active" : ""} aria-pressed={mode === "ranked"} onClick={() => setMode("ranked")}>
              Ranked
            </button>
            <button className={mode === "rate" ? "active" : ""} aria-pressed={mode === "rate"} onClick={() => setMode("rate")}>
              ★ Quick rate
            </button>
          </div>
          {mode === "rate" && raters.length > 1 && (
            <div className="score-who">
              <span className="score-who-lbl">{rater ? "Rating as" : "Who's rating?"}</span>
              <div className="score-seg" role="group" aria-label="Who is rating">
                {raters.map((r) => (
                  <button key={r.id} className={r.id === rater?.id ? "active" : ""} style={{ "--aura": r.color } as React.CSSProperties} aria-pressed={r.id === rater?.id} onClick={() => pickRater(r.id)}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mode === "ranked" &&
            (next ? (
              <button className="rk-next" onClick={() => onSelect(next)}>
                Next to rate: {displayTitle(next)} ›
              </button>
            ) : (
              <span className="rk-done">✓ {rater?.label} has rated everything</span>
            ))}
          {mode === "rate" && rater && (
            <span className="rk-hint">
              {myCount}/{entries.length} rated · tap a title for comments
            </span>
          )}
        </div>

        <div className="wr-body">
          {mode === "rate" ? (
            rater ? (
              <ul className="rk-list qr-list" style={{ "--aura": rater.color } as React.CSSProperties}>
                {entries.map((e) => {
                  const mine = scores[rater.id]?.[e.id];
                  return (
                    <li key={e.id} className={`qr-row ${mine ? "rated" : ""}`}>
                      <button className="rk-title qr-title" style={{ "--aura": e.wm.aura } as React.CSSProperties} onClick={() => onSelect(e)}>
                        <span className="rk-name">{displayTitle(e)}</span>
                        <span className="rk-meta">
                          {e.year}
                          {watched[e.id] ? " · watched" : ""}
                        </span>
                      </button>
                      <div className="score-row qr-strip" role="radiogroup" aria-label={`${rater.label}'s score for ${displayTitle(e)}`}>
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                          <button
                            key={n}
                            role="radio"
                            aria-checked={mine !== undefined && Math.floor(mine) === n}
                            aria-label={`${n} out of 10`}
                            className={`${mine !== undefined && Math.floor(mine) === n ? "picked" : ""} ${n <= (mine ?? 0) ? "lit" : ""}`}
                            onClick={() => setScore(e.id, mine !== undefined && Math.floor(mine) === n ? null : n)}
                          >
                            {n}
                          </button>
                        ))}
                <button
                  type="button"
                  className={`half ${mine && mine % 1 ? "picked" : ""}`}
                  aria-pressed={Boolean(mine && mine % 1)}
                  aria-label="Add half a point"
                  title="Add half a point"
                  disabled={!mine || mine >= 10}
                  onClick={() => mine && setScore(e.id, toggleHalf(mine))}
                >
                  +½
                </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="wr-empty big">Pick who&apos;s rating above, then tap a number on each movie.</p>
            )
          ) : (
            <>
          <div className="rk-head" aria-hidden="true">
            <span className="rk-rank">#</span>
            <span className="rk-title" />
            {raters.map((p) => (
              <button key={p.id} className={`rk-cell rk-sort ${by === p.id ? "sorted" : ""}`} style={{ "--aura": p.color } as React.CSSProperties} onClick={() => setBy(p.id)} title={`Rank by ${p.label}'s scores`}>
                {p.label}
              </button>
            ))}
            {raters.length > 1 && <button className={`rk-avg rk-sort ${by === "crew" ? "sorted" : ""}`} onClick={() => setBy("crew")} title="Rank by the crew average">
              Avg
            </button>}
          </div>

          {ranked.length ? <ol className="rk-list">{ranked.map((r, i) => row(r, i + 1))}</ol> : <p className="wr-empty big">Nothing rated yet. Switch to Quick rate and work your way down the list.</p>}

          {unranked.length > 0 && (
            <>
              <h3 className="wr-h3 rk-unranked">Not rated yet</h3>
              <ul className="rk-list dim">{unranked.map((r) => row(r, null))}</ul>
            </>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
