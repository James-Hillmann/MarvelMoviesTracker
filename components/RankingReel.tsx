"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toggleHalf, average, formatScore, MAX_TAKE_LENGTH, Rater, ScoreBoard, scoreColor, scoresFor, TakeBoard } from "@/lib/raters";
import { WatchedMap } from "@/lib/stats";
import { RUNTIMES } from "@/lib/runtimes";
import { displayTitle, Entry, PHASE_BOSSES, PHASE_LABELS } from "@/lib/timeline";
import { ArtMap, backdropSrcSet, posterAt } from "@/lib/useArtwork";
import Wordmark from "./Wordmark";

interface Props {
  /** every title that can be rated, in the board's current order */
  entries: Entry[];
  art: ArtMap;
  scores: ScoreBoard;
  takes: TakeBoard;
  raters: Rater[];
  rater: Rater | undefined;
  watched: WatchedMap;
  pickRater: (id: string) => void;
  setScore: (id: string, score: number | null) => void;
  setTake: (id: string, text: string) => void;
  /** the plain table + quick-rate view, for when you just want to get it done */
  onOpenList: () => void;
  onClose: () => void;
}

type Order = "ranked" | "watch";

const VERDICTS: [number, string][] = [
  [9.5, "Masterpiece"],
  [8.5, "All-timer"],
  [7.5, "Certified banger"],
  [6.5, "Solid"],
  [5.5, "Fine, I guess"],
  [4.5, "Mid"],
  [3, "Rough"],
  [0, "Snap it away"],
];
/** public TMDB score (0–10) per title, fetched once when its frame first comes up */
const worldCache = new Map<string, number | null>();
function useWorldScore(id: string, enabled: boolean): number | null {
  const [score, setScore] = useState<number | null>(worldCache.get(id) ?? null);
  useEffect(() => {
    if (!enabled || worldCache.has(id)) return;
    let cancelled = false;
    fetch(`/api/title/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { score?: number; votes?: number } | null) => {
        const v = d?.score && d.votes ? d.score : null;
        worldCache.set(id, v);
        if (!cancelled) setScore(v);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, enabled]);
  return score;
}

/** where the title sits in the saga, e.g. "PHASE TWO · ULTRON" */
function chapterLine(e: Entry): string {
  if (e.phase === undefined) return e.type === "netflix" ? "DEFENDERS SAGA · NETFLIX" : "DISNEY+ SERIES";
  const phase = PHASE_LABELS[e.phase]?.split("—")[0].trim() ?? `Phase ${e.phase}`;
  const boss = PHASE_BOSSES[e.phase]?.name;
  return (boss ? `${phase} · vs ${boss}` : phase).toUpperCase();
}

function watchLine(e: Entry, watchedAt: number | undefined): string {
  const mins = e.type === "movie" ? RUNTIMES[e.id] : undefined;
  const run = mins ? `${Math.floor(mins / 60)}H ${String(mins % 60).padStart(2, "0")}M` : null;
  const when = watchedAt
    ? `WATCHED ${new Date(watchedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }).toUpperCase()}`
    : "NOT WATCHED YET";
  return run ? `${when} · ${run}` : when;
}

const verdictFor = (avg: number) => VERDICTS.find(([min]) => avg >= min)?.[1] ?? "";

/**
 * Rankings as a strip of film: one full-screen frame per title, scrolled
 * (and snapped) top to bottom. Each frame carries the crew's score, each
 * person's review, and the controls to add your own.
 */
export default function RankingReel({ entries, art, scores, takes, raters, rater, watched, pickRater, setScore, setTake, onOpenList, onClose }: Props) {
  const [order, setOrder] = useState<Order>("ranked");
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  // The ranked order is frozen when you open the reel or flip the switch, so
  // a frame doesn't fly off to a new position the moment you score it.
  const sortKey = useRef(0);
  const [, bump] = useState(0);
  const frozen = useRef<{ key: string; ids: string[]; ranked: number } | null>(null);
  const cacheKey = `${order}:${sortKey.current}:${entries.map((e) => e.id).join(",")}`;
  if (frozen.current?.key !== cacheKey) {
    let list = entries;
    let rankedCount = 0;
    if (order === "ranked") {
      const avg = (e: Entry) => average(scoresFor(scores, e.id, raters));
      const ranked = entries.filter((e) => avg(e) !== null).sort((a, b) => (avg(b) as number) - (avg(a) as number) || a.year - b.year);
      list = [...ranked, ...entries.filter((e) => avg(e) === null)];
      rankedCount = ranked.length;
    }
    frozen.current = { key: cacheKey, ids: list.map((e) => e.id), ranked: rankedCount };
  }
  const frames = useMemo(
    () => frozen.current!.ids.map((id) => entries.find((e) => e.id === id)).filter((e): e is Entry => Boolean(e)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cacheKey],
  );

  // The strip is moved by a transform, one frame per step, rather than by
  // native scrolling: the slide then always plays, at the same speed, whatever
  // the browser's own scroll settings are.
  const count = useRef(0);
  const goTo = useCallback((i: number) => setActive(Math.max(0, Math.min(count.current - 1, i))), []);

  const reorder = (next: Order) => {
    sortKey.current += 1;
    setOrder(next);
    bump((n) => n + 1);
    setActive(0);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return onClose();
      if ((e.target as HTMLElement | null)?.closest("textarea, input")) return;
      if (e.key === "ArrowDown" || e.key === "j" || e.key === "PageDown") {
        e.preventDefault();
        goTo(Math.min(frames.length - 1, active + 1));
      }
      if (e.key === "ArrowUp" || e.key === "k" || e.key === "PageUp") {
        e.preventDefault();
        goTo(Math.max(0, active - 1));
      }
      // number keys score the frame you're on: 1–9, and 0 for a ten
      if (rater && /^[0-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const frame = frames[active];
        if (frame) setScore(frame.id, e.key === "0" ? 10 : Number(e.key));
      }
      // "." adds or removes the half point
      if (rater && e.key === ".") {
        const frame = frames[active];
        const cur = frame ? scores[rater.id]?.[frame.id] : undefined;
        if (frame && cur && cur < 10) setScore(frame.id, toggleHalf(cur));
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose, goTo, active, frames, rater, scores, setScore]);

  count.current = frames.length;

  // one wheel flick or swipe = one frame, then wait for the slide to finish
  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let lockedUntil = 0;
    const step = (dir: 1 | -1) => {
      const now = performance.now();
      if (now < lockedUntil) return;
      lockedUntil = now + 850;
      setActive((a) => Math.max(0, Math.min(count.current - 1, a + dir)));
    };
    // a scorecard taller than its frame scrolls itself first
    const cardCanScroll = (target: EventTarget | null, dir: 1 | -1) => {
      const card = (target as HTMLElement | null)?.closest?.(".reel-card");
      if (!card || card.scrollHeight <= card.clientHeight + 1) return false;
      return dir > 0 ? card.scrollTop + card.clientHeight < card.scrollHeight - 1 : card.scrollTop > 0;
    };
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 8) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      if (cardCanScroll(e.target, dir)) return;
      e.preventDefault();
      step(dir);
    };
    let startY: number | null = null;
    let startTarget: EventTarget | null = null;
    const onTouchStart = (e: TouchEvent) => {
      startY = e.touches[0].clientY;
      startTarget = e.target;
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (startY === null) return;
      const dy = startY - e.changedTouches[0].clientY;
      startY = null;
      if (Math.abs(dy) < 45) return;
      const dir = dy > 0 ? 1 : -1;
      if (cardCanScroll(startTarget, dir)) return;
      step(dir);
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  // titles scored since the order was frozen wait for the next sort to get a number
  const rankOf = (i: number) => (i < frozen.current!.ranked ? i + 1 : null);
  const myCount = rater ? entries.filter((e) => scores[rater.id]?.[e.id]).length : 0;

  return (
    <div className="reel" role="dialog" aria-modal="true" aria-label="Rankings" style={{ "--aura": frames[active]?.wm.aura ?? "#ffd82a" } as React.CSSProperties}>
      <header className="reel-hud">
        <div className="reel-brand">
          <span className="reel-rec" aria-hidden="true" />
          <span className="reel-brand-name">Rankings</span>
          <span className="reel-counter" aria-live="polite">
            <b>{String(active + 1).padStart(2, "0")}</b>/{String(frames.length).padStart(2, "0")}
          </span>
        </div>

        <div className="reel-controls">
          <div className="reel-seg" role="group" aria-label="Order">
            <button className={order === "ranked" ? "on" : ""} aria-pressed={order === "ranked"} onClick={() => reorder("ranked")}>
              Ranked
            </button>
            <button className={order === "watch" ? "on" : ""} aria-pressed={order === "watch"} onClick={() => reorder("watch")}>
              Watch order
            </button>
          </div>
          {raters.length > 1 && (
            <div className="reel-seg who" role="group" aria-label="Who is rating">
              {raters.map((r) => (
                <button key={r.id} className={r.id === rater?.id ? "on" : ""} style={{ "--aura": r.color } as React.CSSProperties} aria-pressed={r.id === rater?.id} onClick={() => pickRater(r.id)}>
                  {r.label}
                </button>
              ))}
            </div>
          )}
          <button className="reel-btn" onClick={onOpenList} title="Plain list with quick rate">
            ☰ <span>List</span>
          </button>
          <button className="reel-btn close" onClick={onClose} aria-label="Close rankings">
            ✕
          </button>
        </div>
      </header>

      <div className="reel-scroll" ref={scroller}>
        <div className="reel-strip" style={{ transform: `translate3d(0, ${-active * 100}dvh, 0)` }}>
          {frames.map((e, i) => (
            <Frame
              key={e.id}
              entry={e}
              index={i}
              live={i === active}
              near={Math.abs(i - active) <= 1}
              rank={rankOf(i)}
              art={art[e.id]}
              scores={scores}
              takes={takes}
              raters={raters}
              rater={rater}
              watchedAt={watched[e.id]}
              setScore={setScore}
              setTake={setTake}
              onNext={i < frames.length - 1 ? () => goTo(i + 1) : undefined}
            />
          ))}
        </div>
      </div>

      {/* the reel at a glance: one tick per frame, lit where someone has scored */}
      <nav className="reel-map" aria-label="Jump to a title">
        {frames.map((e, i) => (
          <button
            key={e.id}
            className={`${i === active ? "here" : ""} ${scoresFor(scores, e.id, raters).length ? "scored" : ""}`}
            style={{ "--aura": e.wm.aura } as React.CSSProperties}
            onClick={() => goTo(i)}
            aria-label={displayTitle(e)}
            title={displayTitle(e)}
          />
        ))}
      </nav>

      <footer className="reel-foot">
        <span>{rater ? `${rater.label} · ${myCount}/${entries.length} rated` : "Pick who's rating"}</span>
        <span className="reel-keys">↑ ↓ move · 1–9, 0 = score · . = ½ · esc close</span>
      </footer>
    </div>
  );
}

function Frame({
  entry,
  index,
  live,
  near,
  rank,
  art,
  scores,
  takes,
  raters,
  rater,
  watchedAt,
  setScore,
  setTake,
  onNext,
}: {
  entry: Entry;
  index: number;
  live: boolean;
  near: boolean;
  rank: number | null;
  art: ArtMap[string] | undefined;
  scores: ScoreBoard;
  takes: TakeBoard;
  raters: Rater[];
  rater: Rater | undefined;
  /** when it was checked off, if it has been */
  watchedAt: number | undefined;
  setScore: (id: string, score: number | null) => void;
  setTake: (id: string, text: string) => void;
  onNext?: () => void;
}) {
  const all = scoresFor(scores, entry.id, raters);
  const avg = average(all);
  const mine = rater ? scores[rater.id]?.[entry.id] : undefined;
  const myTake = rater ? takes[entry.id]?.[rater.id]?.text ?? "" : "";
  const [hover, setHover] = useState<number | null>(null);
  const [draft, setDraft] = useState(myTake);
  useEffect(() => setDraft(myTake), [rater?.id, myTake]);
  const dirty = draft.trim() !== myTake;
  const spread = all.length > 1 ? Math.max(...all.map((s) => s.score)) - Math.min(...all.map((s) => s.score)) : 0;
  const poster = posterAt(art?.poster, "w500");
  const watched = Boolean(watchedAt);
  const world = useWorldScore(entry.id, near);
  const gap = avg !== null && world !== null ? avg - world : null;

  return (
    <section
      className={`reel-frame ${live ? "live" : ""} ${rank && rank <= 3 ? `podium p${rank}` : ""}`}
      data-frame={index}
      style={{ "--aura": entry.wm.aura } as React.CSSProperties}
      aria-label={displayTitle(entry)}
    >
      <div className="reel-edge top" aria-hidden="true">
        <span>▸ {String(index + 1).padStart(2, "0")}A</span>
        <span>{chapterLine(entry)}</span>
        <span className={watched ? "ok" : ""}>{watchLine(entry, watchedAt)}</span>
      </div>

      <div className="reel-gate">
        {/* only the frames around the gate carry their backdrop */}
        {near && art?.backdrop ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="reel-bg" src={art.backdrop} srcSet={backdropSrcSet(art.backdrop)} sizes="100vw" alt="" loading="lazy" decoding="async" />
        ) : (
          <div className="reel-bg fallback" style={{ backgroundImage: entry.wm.gradient }} />
        )}
        <div className="reel-shade" />

        <div className="reel-body">
          <div className="reel-left">
            <div className={`reel-rank ${rank ? "" : "none"}`}>
              <span className="reel-rank-hash">{rank ? "#" : ""}</span>
              {rank ?? (avg !== null ? "NEW" : "??")}
            </div>
            {poster && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="reel-poster" src={poster} alt="" loading="lazy" decoding="async" />
            )}
            <div className="reel-titleblock">
              {entry.sub && <div className="sub-label">{entry.sub}</div>}
              <Wordmark entry={entry} base={2.6} />
              <div className="reel-meta">
                <span>{entry.year}</span>
                {entry.phase ? <span>Phase {entry.phase}</span> : <span>Series</span>}
                <span className={watched ? "seen" : ""}>{watched ? "✓ Watched" : "Not watched yet"}</span>
              </div>
            </div>
          </div>

          <div className="reel-card">
            <div className="reel-score" style={{ "--score": avg !== null ? scoreColor(avg) : "rgba(255,255,255,0.3)" } as React.CSSProperties}>
              <div className="reel-score-n">{avg !== null ? formatScore(Math.round(avg * 10) / 10) : "–"}</div>
              <div className="reel-score-side">
                <span className="reel-score-of">/ 10</span>
                <span className="reel-verdict">{avg !== null ? verdictFor(avg) : "Unrated"}</span>
                {spread >= 3 && <span className="reel-beef">⚔ Split decision · {spread} apart</span>}
              </div>
            </div>

            <ul className="reel-reviews">
              {raters.map((r) => {
                const s = scores[r.id]?.[entry.id];
                const t = takes[entry.id]?.[r.id];
                return (
                  <li key={r.id} className={s || t ? "" : "empty"} style={{ "--aura": r.color, "--i": raters.indexOf(r) } as React.CSSProperties}>
                    <div className="reel-review-head">
                      <span className="reel-review-name">{r.label}</span>
                      <span className="reel-pips" aria-hidden="true">
                        {Array.from({ length: 10 }, (_, k) => (
                          <i key={k} className={s && k < s ? (k + 1 > s ? "on half" : "on") : ""} style={{ "--k": k } as React.CSSProperties} />
                        ))}
                      </span>
                      <span className="reel-review-n">{s ?? "–"}</span>
                    </div>
                    {t ? <p>“{t.text}”</p> : <p className="quiet">{s ? "No comment." : "Hasn't rated this one."}</p>}
                  </li>
                );
              })}
            </ul>

            {rater ? (
              <div className="reel-mine" style={{ "--aura": rater.color } as React.CSSProperties}>
                <div className="reel-mine-lbl">{rater.label}&apos;s call</div>
                <div className="reel-dial" role="radiogroup" aria-label={`${rater.label}'s score out of 10`} onMouseLeave={() => setHover(null)}>
                  {Array.from({ length: 10 }, (_, k) => k + 1).map((n) => (
                    <button
                      key={n}
                      role="radio"
                      aria-checked={mine !== undefined && Math.floor(mine) === n}
                      aria-label={`${n} out of 10`}
                      tabIndex={live ? 0 : -1}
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
                  tabIndex={live ? 0 : -1}
                  onClick={() => mine && setScore(entry.id, toggleHalf(mine))}
                >
                  +½
                </button>
                </div>
                <form
                  className="reel-take"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    if (dirty) setTake(entry.id, draft);
                  }}
                >
                  <input
                    value={draft}
                    maxLength={MAX_TAKE_LENGTH}
                    tabIndex={live ? 0 : -1}
                    placeholder="Say something about it…"
                    aria-label="Your comment"
                    onChange={(ev) => setDraft(ev.target.value)}
                  />
                  <button type="submit" disabled={!dirty} tabIndex={live ? 0 : -1}>
                    {myTake && !draft.trim() ? "Delete" : myTake ? "Update" : "Post"}
                  </button>
                </form>
              </div>
            ) : (
              <p className="reel-pick">Pick who&apos;s rating at the top to score this one.</p>
            )}
          </div>
        </div>

        {onNext && (
          <button className="reel-next" onClick={onNext} tabIndex={live ? 0 : -1} aria-label="Next title">
            <span>Next frame</span>
            <i aria-hidden="true">▾</i>
          </button>
        )}
      </div>

      <div className="reel-edge bottom" aria-hidden="true">
        <span>{displayTitle(entry).toUpperCase()}</span>
        <span>
          {avg !== null ? `YOU ${avg.toFixed(1)}` : "YOU –"}
          {world !== null ? ` · WORLD ${world.toFixed(1)}` : ""}
          {gap !== null && Math.abs(gap) >= 1.5 ? <b className="hot"> · HOT TAKE {gap > 0 ? "▲" : "▼"}{Math.abs(gap).toFixed(1)}</b> : null}
        </span>
        <span>{String(index + 1).padStart(2, "0")} ◂</span>
      </div>
    </section>
  );
}
