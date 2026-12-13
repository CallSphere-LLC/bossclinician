import { addInterval } from "./pricing";

/** Monthly installments after a deposit, all on/before the promised payoff
 * date. When the deposit falls on a later day of the month than the payoff
 * date's day (a Dec 12 deposit against a June 8 payoff), the monthly payments
 * move to the payoff day (Jan 8 ... Jun 8), so every month up to and including
 * the payoff month carries one payment. Otherwise they fall on the deposit day.
 * `chargeAnchorAt` is set only when the payments were moved; Stripe billing is
 * then anchored there. The final installment absorbs integer-cent rounding. */
export function deadlinePlan(totalCents: number, depositCents: number, dueBy: string, enrolledAt: Date) {
  if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(depositCents) || depositCents <= 0 || totalCents <= depositCents) throw new Error("Invalid deposit plan amounts");
  const deadline = new Date(dueBy.slice(0,10) + "T23:59:59.999Z");
  if (!Number.isFinite(deadline.getTime()) || !Number.isFinite(enrolledAt.getTime())) throw new Error("Invalid plan date");
  const payoffDay = deadline.getUTCDate();
  const dates: Date[] = [];
  let chargeAnchorAt: string | null = null;
  if (enrolledAt.getUTCDate() > payoffDay) {
    const first = new Date(Date.UTC(enrolledAt.getUTCFullYear(), enrolledAt.getUTCMonth()+1, payoffDay,
      enrolledAt.getUTCHours(), enrolledAt.getUTCMinutes(), enrolledAt.getUTCSeconds()));
    chargeAnchorAt = first.toISOString();
    for (let n=0;n<120;n++) {
      const next = addInterval(first,"month",n);
      if (next > deadline) break;
      dates.push(next);
    }
  } else {
    for (let n=1;n<=120;n++) {
      const next = addInterval(enrolledAt,"month",n);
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
