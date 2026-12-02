/**
 * How much of a date range the synced Google Analytics data covers.
 *
 * GA only has data up to the last day the site sent any, which can be well
 * before today (and before the first sync there is none). Comparing a period
 * that is mostly empty with a full one reads as a fake collapse, so a
 * period-over-period change is only shown when both periods are covered for
 * the same number of days.
 *
 * Coverage is the overlap of each period with [first synced day, last synced
 * day] — not a count of days with traffic, so a quiet day on a small site does
 * not hide every change. The last `graceDays` of the current period count as
 * covered when the data reaches that close (today's import is partial and GA
 * revises the last ~48h). Dates are YYYY-MM-DD. Pure — tested.
 */

const DAY_MS = 86_400_000;

function dayNum(d: string): number {
  const [y, m, day] = d.split("-").map(Number);
  return Math.round(Date.UTC(y!, (m ?? 1) - 1, day ?? 1) / DAY_MS);
}

function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart) + 1);
}

export interface GaCoverage {
  /** Last day GA has synced data for, or null when nothing is synced. */
  latestDate: string | null;
  currentDays: number;
  previousDays: number;
  /** The current period runs past the last synced day. */
  endsBeforeRange: boolean;
  /** Both periods are covered for the same number of days: a change is meaningful. */
  comparable: boolean;
}

export function gaCoverage(opts: {
  firstDate: string | null;
  lastDate: string | null;
  current: { startDate: string; endDate: string };
  previous: { startDate: string; endDate: string };
  graceDays?: number;
}): GaCoverage {
  const { firstDate, lastDate, current, previous } = opts;
  const grace = opts.graceDays ?? 1;
  if (!firstDate || !lastDate) {
    return { latestDate: lastDate, currentDays: 0, previousDays: 0, endsBeforeRange: false, comparable: false };
  }
  const curEnd = dayNum(current.endDate);
  const first = dayNum(firstDate);
  const last = dayNum(lastDate);
  const effectiveLast = last >= curEnd - grace ? Math.max(last, curEnd) : last;
  const currentDays = overlap(dayNum(current.startDate), curEnd, first, effectiveLast);
  const previousDays = overlap(dayNum(previous.startDate), dayNum(previous.endDate), first, effectiveLast);
  return {
    latestDate: lastDate,
    currentDays,
    previousDays,
    endsBeforeRange: last < curEnd,
    comparable: currentDays > 0 && currentDays === previousDays,
  };
}
