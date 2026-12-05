import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { RATERS, ScoreBoard, Take, TakeBoard } from "./raters";

/**
 * Shared watch-progress store.
 *  - Upstash Redis (REST API, no SDK needed) when env vars are present — the
 *    deployed, shared-between-James-and-Deniz mode.
 *  - Local JSON file fallback for dev so the site works with zero setup.
 */

export type WatchedMap = Record<string, number>; // id -> epoch ms watched
export type RatingMap = Record<string, number>; // id -> 1..10 (half-stars out of 5)

/** each per-profile hash we keep; "watched" keeps its original key + file names */
type Bucket = "watched" | "ratings" | "scores";

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;

const redisKey = (profile: string, bucket: Bucket = "watched") => `mcu:${bucket}:${profile}`;

// project-local file for dev; /tmp fallback keeps the API alive on a
// read-only serverless filesystem (ephemeral!) until Redis is connected
const fileCandidates = (profile: string, bucket: Bucket = "watched") => {
  const stem = bucket === "watched" ? "progress" : bucket;
  return [
    path.join(process.cwd(), ".data", `${stem}-${profile}.json`),
    path.join(os.tmpdir(), `mcu-${stem}-${profile}.json`),
  ];
};

export function storageKind(): "redis" | "file" {
  return REDIS_URL && REDIS_TOKEN ? "redis" : "file";
}

async function redisCmd(cmd: unknown[]): Promise<unknown> {
  const res = await fetch(REDIS_URL as string, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cmd),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis error ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as { result: unknown };
  return data.result;
}

async function readFileMap(profile: string, bucket: Bucket = "watched"): Promise<Record<string, number>> {
  for (const file of fileCandidates(profile, bucket)) {
    try {
      return JSON.parse(await fs.readFile(file, "utf8")) as WatchedMap;
    } catch {
      /* try next */
    }
  }
  return {};
}

async function writeFileMap(profile: string, map: Record<string, number>, bucket: Bucket = "watched"): Promise<void> {
  let lastErr: unknown;
  for (const file of fileCandidates(profile, bucket)) {
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(map, null, 2));
      return;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

export async function getWatched(profile: string): Promise<WatchedMap> {
  if (storageKind() === "redis") {
    const flat = (await redisCmd(["HGETALL", redisKey(profile)])) as string[] | null;
    const map: WatchedMap = {};
    if (Array.isArray(flat)) {
      for (let i = 0; i < flat.length; i += 2) {
        map[flat[i]] = Number(flat[i + 1]) || 0;
      }
    }
    return map;
  }
  return readFileMap(profile);
}

export async function setWatched(profile: string, id: string, watched: boolean): Promise<WatchedMap> {
  if (storageKind() === "redis") {
    if (watched) {
      await redisCmd(["HSET", redisKey(profile), id, String(Date.now())]);
    } else {
      await redisCmd(["HDEL", redisKey(profile), id]);
    }
    return getWatched(profile);
  }
  const map = await readFileMap(profile);
  if (watched) map[id] = Date.now();
  else delete map[id];
  await writeFileMap(profile, map);
  return map;
}

/** Marks a title watched, keeping the original date if it was already watched. */
export async function markWatched(profile: string, id: string): Promise<void> {
  if (storageKind() === "redis") {
    await redisCmd(["HSETNX", redisKey(profile), id, String(Date.now())]);
    return;
  }
  const map = await readFileMap(profile);
  if (map[id]) return;
  map[id] = Date.now();
  await writeFileMap(profile, map);
}

async function getHash(profile: string, bucket: Bucket): Promise<Record<string, number>> {
  if (storageKind() === "redis") {
    const flat = (await redisCmd(["HGETALL", redisKey(profile, bucket)])) as string[] | null;
    const map: Record<string, number> = {};
    if (Array.isArray(flat)) {
      for (let i = 0; i < flat.length; i += 2) map[flat[i]] = Number(flat[i + 1]) || 0;
    }
    return map;
  }
  return readFileMap(profile, bucket);
}

/**
 * A profile's ratings, as the War Room sees them: the average of its members'
 * personal 1–10 scores, falling back to the old shared star rating (same 1–10
 * scale) for titles nobody has scored yet.
 */
export async function getRatings(profile: string): Promise<RatingMap> {
  const members = RATERS.filter((r) => r.profile === profile);
  const [legacy, ...personal] = await Promise.all([
    getHash(profile, "ratings"),
    ...members.map((r) => getHash(r.id, "scores")),
  ]);
  const map: RatingMap = { ...legacy };
  for (const id of new Set(personal.flatMap((m) => Object.keys(m)))) {
    const vals = personal.map((m) => m[id]).filter((v) => v > 0);
    if (vals.length) map[id] = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
  }
  return map;
}

/** rating 1..10, or null to clear */
export async function setRating(profile: string, id: string, rating: number | null): Promise<RatingMap> {
  if (storageKind() === "redis") {
    if (rating === null) await redisCmd(["HDEL", redisKey(profile, "ratings"), id]);
    else await redisCmd(["HSET", redisKey(profile, "ratings"), id, String(rating)]);
    return getRatings(profile);
  }
  const map = await readFileMap(profile, "ratings");
  if (rating === null) delete map[id];
  else map[id] = rating;
  await writeFileMap(profile, map, "ratings");
  return getRatings(profile);
}

/* ---------- personal 1–10 scores + one comment per person per title ---------- */

export async function getScoreBoard(): Promise<ScoreBoard> {
  const maps = await Promise.all(RATERS.map((r) => getHash(r.id, "scores")));
  return Object.fromEntries(RATERS.map((r, i) => [r.id, maps[i]]));
}

/** score 1..10, or null to clear */
export async function setScore(rater: string, id: string, score: number | null): Promise<void> {
  if (storageKind() === "redis") {
    if (score === null) await redisCmd(["HDEL", redisKey(rater, "scores"), id]);
    else await redisCmd(["HSET", redisKey(rater, "scores"), id, String(score)]);
    return;
  }
  const map = await readFileMap(rater, "scores");
  if (score === null) delete map[id];
  else map[id] = score;
  await writeFileMap(rater, map, "scores");
}

const TAKES_KEY = "mcu:takes";
const TAKES_FILE = "all"; // -> .data/takes-all.json
const takeField = (id: string, rater: string) => `${id}|${rater}`;

async function readTakeFields(): Promise<Record<string, Take>> {
  if (storageKind() === "redis") {
    const flat = (await redisCmd(["HGETALL", TAKES_KEY])) as string[] | null;
    const out: Record<string, Take> = {};
    if (Array.isArray(flat)) {
      for (let i = 0; i < flat.length; i += 2) {
        try {
          const raw: unknown = flat[i + 1];
          out[flat[i]] = (typeof raw === "string" ? JSON.parse(raw) : raw) as Take;
        } catch {
          /* skip a corrupt comment rather than lose the board */
        }
      }
    }
    return out;
  }
  return (await readFileMap(TAKES_FILE, "takes" as Bucket)) as unknown as Record<string, Take>;
}

export async function getTakeBoard(): Promise<TakeBoard> {
  const board: TakeBoard = {};
  for (const [field, take] of Object.entries(await readTakeFields())) {
    const [id, rater] = field.split("|");
    if (!id || !rater || !take?.text) continue;
    (board[id] ??= {})[rater] = take;
  }
  return board;
}

/** text, or null/empty to delete */
export async function setTake(rater: string, id: string, text: string | null): Promise<void> {
  const field = takeField(id, rater);
  const take: Take | null = text ? { text, ts: Date.now() } : null;
  if (storageKind() === "redis") {
    if (take) await redisCmd(["HSET", TAKES_KEY, field, JSON.stringify(take)]);
    else await redisCmd(["HDEL", TAKES_KEY, field]);
    return;
  }
  const map = (await readFileMap(TAKES_FILE, "takes" as Bucket)) as unknown as Record<string, Take>;
  if (take) map[field] = take;
  else delete map[field];
  await writeFileMap(TAKES_FILE, map as unknown as Record<string, number>, "takes" as Bucket);
}
