import { addInterval } from "./pricing";

/** Boss Clinician runs on Pacific time: the payoff date ("paid by June 8") and
 * the deposit's day of month are read there, not in UTC. */
const ZONE = "America/Los_Angeles";

function zoneParts(at: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
  }).formatToParts(at).map((p) => [p.type, p.value]));
  return { y: +parts.year, m: +parts.month, d: +parts.day, h: +parts.hour, min: +parts.minute, s: +parts.second };
}

/** The instant of a Pacific wall-clock time (month is 1-based and may overflow). */
function zoneTime(y: number, m: number, d: number, h: number): Date {
  const guess = Date.UTC(y, m - 1, d, h);
  const p = zoneParts(new Date(guess));
  const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - guess;
  return new Date(guess - offset);
}

/** The last instant of the payoff date, Pacific time. */
export function payoffDeadline(dueBy: string): Date {
  const [y, m, d] = dueBy.slice(0, 10).split("-").map(Number);
  return new Date(zoneTime(y, m, d + 1, 0).getTime() - 1);
}

/** Moved payments are charged at 10 a.m. Pacific on the payoff day of month
 * (18:00 UTC in winter), which is that same date anywhere in the US. */
const MOVED_CHARGE_HOUR = 10;

/** Monthly installments after a deposit, all on/before the promised payoff
 * date. When the deposit falls on a later day of the month than the payoff
 * date's day (a Dec 12 deposit against a June 8 payoff), the monthly payments
 * move to the payoff day (Jan 8 ... Jun 8), so every month up to and including
 * the payoff month carries one payment. Otherwise they fall on the deposit day.
 * `chargeAnchorAt` is set only when the payments were moved; the Stripe
 * schedule then re-anchors billing there. The final installment absorbs
 * integer-cent rounding. */
export function deadlinePlan(totalCents: number, depositCents: number, dueBy: string, enrolledAt: Date) {
  if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(depositCents) || depositCents <= 0 || totalCents <= depositCents) throw new Error("Invalid deposit plan amounts");
  if (!/^\d{4}-\d{2}-\d{2}/.test(dueBy) || !Number.isFinite(enrolledAt.getTime())) throw new Error("Invalid plan date");
  const deadline = payoffDeadline(dueBy);
  const payoffDay = Number(dueBy.slice(8, 10));
  const local = zoneParts(enrolledAt);
  const dates: Date[] = [];
  let chargeAnchorAt: string | null = null;
  if (local.d > payoffDay) {
    const first = zoneTime(local.y, local.m + 1, payoffDay, MOVED_CHARGE_HOUR);
    chargeAnchorAt = first.toISOString();
    // Stripe bills each month at the anchor's UTC time; quote exactly that.
    for (let n = 0; n < 120; n++) {
      const next = addInterval(first, "month", n);
      if (next > deadline) break;
      dates.push(next);
    }
  } else {
    for (let n = 1; n <= 120; n++) {
      const next = addInterval(enrolledAt, "month", n);
      if (next > deadline) break;
      dates.push(next);
    }
  }
  if (!dates.length) throw new Error("The payment-plan enrollment window has closed");
  const regular = Math.floor((totalCents-depositCents)/dates.length);
  const final = totalCents-depositCents-regular*(dates.length-1);
  return {amountCents:regular, finalInstallmentCents:final, installmentCount:dates.length+1, chargeAnchorAt,
    schedule:[{amountCents:depositCents,dueAt:enrolledAt.toISOString()}, ...dates.map((d,i)=>({amountCents:i===dates.length-1?final:regular,dueAt:d.toISOString()}))]};
}

/** The first monthly charge of a schedule whose payments were moved to the
 * payoff day, or null for plain deposit-day anniversaries. Read from the quoted
 * schedule so the checkout bills exactly what the buyer was shown. */
export function movedChargeAnchor(schedule?: {amountCents:number;dueAt:string}[] | null): Date | null {
  if (!schedule || schedule.length < 2) return null;
  const deposit = new Date(schedule[0].dueAt), first = new Date(schedule[1].dueAt);
  if (!Number.isFinite(deposit.getTime()) || !Number.isFinite(first.getTime())) return null;
  return first.getTime() === addInterval(deposit,"month",1).getTime() ? null : first;
}
