"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ratersFor, ScoreBoard, TakeBoard } from "./raters";

const RATER_STORAGE_KEY = "mcu-rater";

interface Board {
  scores: ScoreBoard;
  takes: TakeBoard;
}

/** Everyone's 1–10 scores + comments, and who is rating on this device. */
export function useScores(profileId: string | null) {
  const [board, setBoard] = useState<Board>({ scores: {}, takes: {} });
  const [raterId, setRaterId] = useState<string | null>(null);

  // only this profile's own people rate here
  const raters = useMemo(() => ratersFor(profileId), [profileId]);

  // remembered per device and profile; a one-person profile needs no asking
  useEffect(() => {
    const saved = localStorage.getItem(`${RATER_STORAGE_KEY}:${profileId}`);
    if (raters.some((r) => r.id === saved)) setRaterId(saved);
    else setRaterId(raters.length === 1 ? raters[0].id : null);
  }, [profileId, raters]);

  const pickRater = useCallback(
    (id: string) => {
      localStorage.setItem(`${RATER_STORAGE_KEY}:${profileId}`, id);
      setRaterId(id);
    },
    [profileId],
  );

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/scores", { cache: "no-store" });
      if (res.ok) setBoard((await res.json()) as Board);
    } catch {
      /* offline */
    }
  }, []);

  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const post = useCallback(async (body: Record<string, unknown>) => {
    try {
      const res = await fetch("/api/scores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) setBoard((await res.json()) as Board);
    } catch {
      /* keep optimistic */
    }
  }, []);

  const setScore = useCallback(
    (id: string, score: number | null) => {
      if (!raterId) return;
      setBoard((b) => {
        const mine = { ...(b.scores[raterId] ?? {}) };
        if (score === null) delete mine[id];
        else mine[id] = score;
        return { ...b, scores: { ...b.scores, [raterId]: mine } };
      });
      return post({ rater: raterId, id, score });
    },
    [raterId, post],
  );

  const setTake = useCallback(
    (id: string, text: string) => {
      if (!raterId) return;
      const clean = text.trim();
      setBoard((b) => {
        const forTitle = { ...(b.takes[id] ?? {}) };
        if (clean) forTitle[raterId] = { text: clean, ts: Date.now() };
        else delete forTitle[raterId];
        return { ...b, takes: { ...b.takes, [id]: forTitle } };
      });
      return post({ rater: raterId, id, take: clean || null });
    },
    [raterId, post],
  );

  return { ...board, raters, rater: raters.find((r) => r.id === raterId), pickRater, setScore, setTake, refresh };
}
