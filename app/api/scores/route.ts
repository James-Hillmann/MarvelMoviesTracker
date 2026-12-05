import { NextRequest, NextResponse } from "next/server";
import { getScoreBoard, getTakeBoard, setScore, setTake } from "@/lib/progressStore";
import { MAX_TAKE_LENGTH, raterById } from "@/lib/raters";
import { entryById } from "@/lib/timeline";

async function board() {
  const [scores, takes] = await Promise.all([getScoreBoard(), getTakeBoard()]);
  return NextResponse.json({ scores, takes }, { headers: { "Cache-Control": "no-store" } });
}

/** everyone's 1–10 scores and comments in one go */
export async function GET() {
  return board();
}

/** set (or clear with null) one person's score and/or comment on one title */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { rater?: string; id?: string; score?: number | null; take?: string | null }
    | null;
  const rater = raterById(body?.rater);
  const { score, take } = body ?? {};
  const validScore = score === undefined || score === null || (Number.isInteger(score) && score >= 1 && score <= 10);
  const validTake = take === undefined || take === null || typeof take === "string";
  if (!rater || !body?.id || !entryById(body.id) || !validScore || !validTake || (score === undefined && take === undefined)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (score !== undefined) await setScore(rater.id, body.id, score);
  if (take !== undefined) await setTake(rater.id, body.id, take?.trim().slice(0, MAX_TAKE_LENGTH) || null);
  return board();
}
