"use client";

import { useEffect, useState } from "react";
import { toggleHalf, average, formatScore, MAX_TAKE_LENGTH, Rater, ScoreBoard, scoreColor, scoresFor, TakeBoard } from "@/lib/raters";
import { Entry } from "@/lib/timeline";

export interface ScoreProps {
  scores: ScoreBoard;
  takes: TakeBoard;
  /** the people on this profile */
  raters: Rater[];
  rater: Rater | undefined;
  pickRater: (id: string) => void;
  setScore: (id: string, score: number | null) => void;
  setTake: (id: string, text: string) => void;
}

/** One title's scoreboard: everyone's 1–10, the crew average, comments, and your own controls. */
export default function ScorePanel({ entry, scores, takes, raters, rater, pickRater, setScore, setTake }: ScoreProps & { entry: Entry }) {
  const all = scoresFor(scores, entry.id, raters);
  const avg = average(all);
  const mine = rater ? scores[rater.id]?.[entry.id] : undefined;
  const myTake = rater ? takes[entry.id]?.[rater.id]?.text ?? "" : "";
  const [hover, setHover] = useState<number | null>(null);
  const [draft, setDraft] = useState(myTake);
  // new title, new person, or a fresh copy from the server: start from what's saved
  useEffect(() => setDraft(myTake), [entry.id, rater?.id, myTake]);

  const others = raters.filter((r) => takes[entry.id]?.[r.id] && r.id !== rater?.id);
  const dirty = draft.trim() !== myTake;

  return (
    <section className="score-panel" aria-label="Scores and comments">
      <div className="score-top">
        <div className="score-avg" style={{ "--score": avg !== null ? scoreColor(avg) : "rgba(255,255,255,0.35)" } as React.CSSProperties}>
          <span className="score-avg-n">{avg !== null ? formatScore(Math.round(avg * 10) / 10) : "–"}</span>
          <span className="score-avg-lbl">{all.length > 1 ? "average" : all.length === 1 ? "one score so far" : "not rated yet"}</span>
        </div>
        <ul className="score-chips">
          {raters.map((r) => {
            const s = scores[r.id]?.[entry.id];
            return (
              <li key={r.id} className={s ? "" : "empty"} style={{ "--aura": r.color } as React.CSSProperties}>
                <span className="score-chip-name">{r.label}</span>
                <span className="score-chip-n">{s ?? "–"}</span>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="score-mine">
        {raters.length > 1 && <div className="score-who">
          <span className="score-who-lbl">{rater ? "Rating as" : "Who's rating?"}</span>
          <div className="score-seg" role="group" aria-label="Who is rating">
            {raters.map((r) => (
              <button
                key={r.id}
                className={r.id === rater?.id ? "active" : ""}
                style={{ "--aura": r.color } as React.CSSProperties}
                aria-pressed={r.id === rater?.id}
                onClick={() => pickRater(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>}

        {rater && (
          <>
            <div
              className="score-row"
              role="radiogroup"
              aria-label={`${rater.label}'s score out of 10`}
              onMouseLeave={() => setHover(null)}
              style={{ "--aura": rater.color } as React.CSSProperties}
            >
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  role="radio"
                  aria-checked={mine !== undefined && Math.floor(mine) === n}
                  aria-label={`${n} out of 10`}
                  className={`${mine !== undefined && Math.floor(mine) === n ? "picked" : ""} ${n <= (hover ?? mine ?? 0) ? "lit" : ""}`}
                  onMouseEnter={() => setHover(n)}
                  onClick={() => setScore(entry.id, mine !== undefined && Math.floor(mine) === n ? null : n)}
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
                  onClick={() => mine && setScore(entry.id, toggleHalf(mine))}
                >
                  +½
                </button>
            </div>

            <form
              className="take-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (dirty) setTake(entry.id, draft);
              }}
            >
              <textarea
                value={draft}
                maxLength={MAX_TAKE_LENGTH}
                rows={2}
                placeholder={`${rater.label}'s take on this one…`}
                aria-label="Your comment"
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="take-save" disabled={!dirty}>
                {myTake && !draft.trim() ? "Delete" : myTake ? "Update" : "Post"}
              </button>
            </form>
          </>
        )}
      </div>

      {others.length > 0 && (
        <ul className="takes">
          {others.map((r) => {
            const t = takes[entry.id][r.id];
            const s = scores[r.id]?.[entry.id];
            return (
              <li key={r.id} style={{ "--aura": r.color } as React.CSSProperties}>
                <div className="take-head">
                  <span className="take-name">{r.label}</span>
                  {s ? <span className="take-score">{s}/10</span> : null}
                  <span className="take-date">{new Date(t.ts).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
                </div>
                <p>{t.text}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
