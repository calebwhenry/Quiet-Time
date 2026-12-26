// How the year is going: the state of each of the 365 days, how far ahead or behind, and when it should finish.
import { compare } from "./compare";
import { verseIdsInRange } from "./books";
import { allTx, getVersesByIds, todayDay, versionOf, type Plan, type TxRec } from "./store";

export interface DayState {
  /** done: every verse checked. warn: something typed is wrong or was skipped. part: begun. empty: not begun. */
  state: "done" | "warn" | "part" | "empty";
  /** Every verse has been written, even if a mistake still needs fixing. This is what counts for the pace. */
  written: boolean;
  /** Share of the day's verses written, 0 to 1. */
  share: number;
  problems: number[];
}

/** `wrong` holds the verses whose typed text has a mistake in it (not just an unfinished verse). */
export function assessDays(plan: Pick<Plan, "days" | "translation">, tx: Map<number, TxRec>, wrong: Set<number>): DayState[] {
  return plan.days.map((passages) => {
    let n = 0, wrote = 0, written = true;
    const problems: number[] = [];
    for (const p of passages) {
      const ids = verseIdsInRange(p.start_id, p.end_id, versionOf(plan));
      const ok = ids.map((id) => ["complete", "unverified"].includes(tx.get(id)?.status ?? ""));
      let last = -1;
      ids.forEach((id, i) => { if (ok[i] || wrong.has(id)) last = i; });
      ids.forEach((id, i) => {
        n++;
        if (ok[i]) wrote++;
        else if (wrong.has(id)) { wrote++; problems.push(id); }
        else if (i < last) problems.push(id); // skipped or cut short, with later verses already written
        else written = false;
      });
    }
    written &&= n > 0;
    return { state: problems.length ? "warn" : written ? "done" : wrote ? "part" : "empty", written, share: n ? wrote / n : 0, problems };
  });
}

export interface Pace {
  /** Days written. */
  written: number;
  /** Positive: days ahead. Negative: days behind. 0: on schedule. */
  diff: number;
  /** First day still to be written (1-based), or null when the year is finished. */
  next: number | null;
  /** Projected last day, counted from the start of the plan (1-based). Null until there is something to go on. */
  finish: number | null;
}
/**
 * On schedule means everything before today is written; today itself may still be open.
 * The projection carries the average pace since day 1 forward, so on schedule ends on the plan's last day.
 */
export function paceOf(days: Pick<DayState, "written" | "share">[], today: number): Pace {
  const total = days.length, t = Math.max(today, 0), owed = Math.min(Math.max(t - 1, 0), total);
  const written = days.filter((d) => d.written).length;
  const diff = written < owed ? written - owed : written > Math.min(t, total) ? written - t : 0;
  const i = days.findIndex((d) => !d.written);
  const next = i < 0 ? null : i + 1;
  const work = days.reduce((a, d) => a + (d.written ? 1 : d.share), 0);
  let finish: number | null = null;
  if (next !== null && work > 0) {
    // Days of the calendar this much writing has taken: today only counts once its reading is done.
    const spent = Math.max(work < owed ? t - 1 : Math.min(work, t), 1);
    const rate = work / spent;
    const f = spent + (total - work) / rate;
    if (f < total * 15) finish = Math.max(Math.ceil(f - 1e-6), t);
  }
  return { written, diff, next, finish };
}

export async function loadDays(plan: Plan): Promise<{ days: DayState[]; pace: Pace; today: number }> {
  const tx = new Map((await allTx()).map((r) => [r.verse_id, r]));
  const drafts = [...tx.values()].filter((r) => r.status === "draft" && r.typed.trim());
  const src = await getVersesByIds(drafts.map((r) => r.verse_id), versionOf(plan));
  const wrong = new Set(drafts.filter((r) => { const s = src.get(r.verse_id); return s && compare(r.typed, s.text).firstError >= 0; }).map((r) => r.verse_id));
  const days = assessDays(plan, tx, wrong), today = todayDay(plan);
  return { days, today, pace: paceOf(days, today) };
}
