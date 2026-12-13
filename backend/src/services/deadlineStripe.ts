import type Stripe from "stripe";
import { stripe } from "../stripe/client";
import { addInterval } from "./pricing";
import { movedChargeAnchor, payoffDeadline } from "./deadlinePlan";

type Contract = {
  installment_count: number;
  amount_cents: number;
  final_installment_cents: number;
  balance_due_by: string;
  payment_schedule?: { amountCents: number; dueAt: string }[] | null;
};

/** Install the finite, rounded contract after the deposit has succeeded.
 * Provider idempotency plus a schedule marker makes webhook replay harmless.
 *
 * Two shapes. Deposit-day anniversaries (deposit on or before the payoff day's
 * day of month): the subscription's own anchor already bills the right days,
 * so only the final payment's amount is set. Payments moved to the payoff day
 * (a Dec 12 deposit billed Jan 8 ... Jun 8): the deposit invoice opened the
 * subscription on Dec 12, so a quiet first phase runs to the first quoted
 * payment, where billing is re-anchored ("phase_start") without proration. */
export async function ensureDeadlineStripeSchedule(subscriptionId:string, orderId:number, contract:Contract) {
  const api = stripe();
  const sub = await api.subscriptions.retrieve(subscriptionId);
  if (sub.status === "canceled") return;
  const existing = typeof sub.schedule === "string" ? sub.schedule : sub.schedule?.id;
  const schedule = existing ? await api.subscriptionSchedules.retrieve(existing) : await api.subscriptionSchedules.create({from_subscription:sub.id},{idempotencyKey:`deadline-schedule-${orderId}`});
  if (schedule.metadata?.bossDeadlineOrder === String(orderId)) return;
  const item = sub.items.data[0];
  if (sub.items.data.length !== 1 || !item) throw new Error("Unexpected items on deadline payment plan");
  const product = typeof item.price.product === "string" ? item.price.product : item.price.product.id;
  const regular = [{price:item.price.id,quantity:1}];
  const finalItems = [{price_data:{currency:item.price.currency,product,unit_amount:contract.final_installment_cents,recurring:{interval:"month" as const,interval_count:1}},quantity:1}];
  // Same Pacific end-of-day as the quote (deadlinePlan).
  const deadline = Math.floor(payoffDeadline(contract.balance_due_by).getTime()/1000);
  const moved = movedChargeAnchor(contract.payment_schedule);
  let phases: Stripe.SubscriptionScheduleUpdateParams.Phase[];

  if (moved) {
    const first = Math.floor(moved.getTime()/1000);
    const monthly = contract.installment_count - 1;
    if (monthly < 1) throw new Error("Deadline plan has no monthly payments");
    const finalStart = Math.floor(addInterval(moved,"month",monthly-1).getTime()/1000);
    const end = Math.floor(addInterval(moved,"month",monthly).getTime()/1000);
    // The quiet phase must end before the subscription's own next renewal,
    // or that renewal would bill an extra installment.
    const periodEnd = (item as unknown as {current_period_end?:number}).current_period_end
      ?? (sub as unknown as {current_period_end?:number}).current_period_end;
    if (!periodEnd || first <= Math.floor(Date.now()/1000) || first > periodEnd) throw new Error("First moved payment is outside the deposit's billing period");
    if (finalStart > deadline) throw new Error("Payment plan exceeds its payoff deadline");
    const start = schedule.current_phase!.start_date;
    // The deposit invoice billed the deposit-day period. Holding it at $0 until
    // the first payment, then re-anchoring there, makes Stripe invoice the full
    // installment on that day (proven on a test clock: Jan 8 $833.33, then Feb 8
    // onward). Keeping the regular price here instead skips that first payment.
    const hold = [{price_data:{currency:item.price.currency,product,unit_amount:0,recurring:{interval:"month" as const,interval_count:1}},quantity:1}];
    phases = [{start_date:start,end_date:first,items:hold,proration_behavior:"none"}];
    if (monthly > 1) {
      phases.push({start_date:first,end_date:finalStart,items:regular,billing_cycle_anchor:"phase_start",proration_behavior:"none"});
      phases.push({start_date:finalStart,end_date:end,items:finalItems,proration_behavior:"none"});
    } else {
      phases.push({start_date:first,end_date:end,items:finalItems,billing_cycle_anchor:"phase_start",proration_behavior:"none"});
    }
  } else {
    const anchor = new Date(sub.billing_cycle_anchor*1000);
    const finalStart = Math.floor(addInterval(anchor,"month",contract.installment_count-1).getTime()/1000);
    const end = Math.floor(addInterval(anchor,"month",contract.installment_count).getTime()/1000);
    if (finalStart > deadline) throw new Error("Payment plan exceeds its payoff deadline");
    phases = [
      {start_date:schedule.current_phase!.start_date,end_date:finalStart,items:regular,proration_behavior:"none"},
      {start_date:finalStart,end_date:end,items:finalItems,proration_behavior:"none"},
    ];
  }
  await api.subscriptionSchedules.update(schedule.id,{end_behavior:"cancel",phases,proration_behavior:"none",metadata:{bossDeadlineOrder:String(orderId)}},{idempotencyKey:`deadline-phases-${orderId}`});
}
