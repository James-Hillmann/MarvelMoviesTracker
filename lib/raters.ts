export interface Rater {
  id: string;
  label: string;
  color: string;
  /** the watch-progress profile this person belongs to */
  profile: string;
}

/** People who score movies. Progress is shared per profile; scores are personal. */
export const RATERS: Rater[] = [
  { id: "james", label: "James", color: "#e8b64c", profile: "james-deniz" },
  { id: "deniz", label: "Deniz", color: "#4cc3e8", profile: "james-deniz" },
  { id: "kate", label: "Kate", color: "#b478e8", profile: "kate" },
];

export function raterById(id: string | null | undefined): Rater | undefined {
  return RATERS.find((r) => r.id === id);
}

export interface Take {
  text: string;
  ts: number;
}
/** rater id -> title id -> 1..10 in half points */
export type ScoreBoard = Record<string, Record<string, number>>;
/** title id -> rater id -> comment */
export type TakeBoard = Record<string, Record<string, Take>>;

export const MAX_TAKE_LENGTH = 500;

/** the people who rate on one profile's side of the site */
export function ratersFor(profile: string | null | undefined): Rater[] {
  return RATERS.filter((r) => r.profile === profile);
}

export function scoresFor(board: ScoreBoard, id: string, raters: Rater[] = RATERS): { rater: Rater; score: number }[] {
  return raters.map((rater) => ({ rater, score: board[rater.id]?.[id] })).filter(
    (x): x is { rater: Rater; score: number } => typeof x.score === "number" && x.score > 0,
  );
}

export function average(scores: { score: number }[]): number | null {
  return scores.length ? scores.reduce((a, s) => a + s.score, 0) / scores.length : null;
}

/** green / gold / red, same thresholds as the TMDB pill */
export function scoreColor(score: number): string {
  return score >= 7 ? "#7dffab" : score >= 5 ? "#ffd82a" : "#ff6b6b";
}

export function formatScore(score: number): string {
  return Number.isInteger(score) ? String(score) : score.toFixed(1);
}

/** scores run 1–10 in half points */
export function isValidScore(v: unknown): v is number {
  return typeof v === "number" && v >= 1 && v <= 10 && Number.isInteger(v * 2);
}

/** 7 -> 7.5 -> 7; a ten has no half above it */
export function toggleHalf(score: number): number {
  return score % 1 ? Math.floor(score) : Math.min(10, score + 0.5);
}
