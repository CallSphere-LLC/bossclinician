import { addToCart, writeCart } from "@/lib/cart";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Elements, ExpressCheckoutElement, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { StripeElementsOptions, StripeExpressCheckoutElementConfirmEvent } from "@stripe/stripe-js";
import { motion, useReducedMotion } from "motion/react";
import { AlertCircle, Check, CreditCard, Loader2, ShieldCheck } from "lucide-react";
import { Seo } from "@/components/Seo";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { Section } from "@/components/luxe/Section";
import { LuxeInput } from "@/components/luxe/LuxeField";
import { BillingAddressFields, EMPTY_ADDRESS, type AddressValue } from "@/components/checkout/BillingAddressFields";
import { CARD_IN_COUPON, CouponField, looksLikeCardNumber } from "@/components/checkout/CouponField";
import { CHECKBOX_YES, CustomFieldInputs } from "@/components/checkout/CustomFieldInputs";
import { OrderBumps } from "@/components/checkout/OrderBumps";
import { OrderSummary } from "@/components/checkout/OrderSummary";
import { describeBilling } from "@/components/checkout/billingLanguage";
import { rememberReceipt, successPath } from "@/components/checkout/receipt";
import {
  appearanceForTheme,
  getStripe,
  paymentElementOptions,
  stripeConfigured,
  stripeTestMode,
} from "@/components/checkout/stripeClient";
import { useOfferQuote } from "@/components/checkout/useOfferQuote";
import { PREVIEW_CART_NOTICE, PREVIEW_SUBMIT_NOTICE, useCheckoutPreview } from "@/components/checkout/checkoutPreview";
import { useMember } from "@/hooks/useMember";
import { useSiteTheme } from "@/lib/siteTheme";
import { OfferCountdown } from "@/components/countdown/OfferCountdown";
import type { OfferDeadlineInfo } from "@/lib/countdown";
import {
  closedRedirect,
  commerceApi,
  commerceErrorMessage,
  isOfferClosed,
  type CheckoutInput,
  type CheckoutResult,
  type PublicOffer,
  type PublicPricingOption,
} from "@/lib/commerceApi";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/cn";
import { api } from "@/lib/api";
import { checkoutButtonStyle } from "@/components/checkout/checkoutStyle";
import { CheckoutMarkdown } from "@/components/checkout/CheckoutMarkdown";
import { checkoutPlainText } from "@/components/checkout/checkoutMarkdown";
import { loungeButtonLabel } from "@/content/loungeRelease";
import { LoungeSeatNotice, LoungeVipWaitlist } from "@/components/checkout/LoungeSeatNotice";
import { CheckoutRequirementsPanel, InvitationRequiredNotice, useCheckoutRequirements, usesInvitationGate } from "@/components/checkout/CheckoutRequirements";
import { isCredentialForYouOffer, NO_GUARANTEE_DISCLAIMER, NO_REFUND_POLICY } from "@/content/credentialForYou";

const EASE_LUXE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Deliberately permissive. The server owns the real rule; this catches typos. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * `/checkout/:offerSlug` — the page the whole business runs through.
 *
 * One page, one form, no hosted redirect: the Payment Element renders card,
 * Apple Pay, Google Pay and the 3DS challenge in place, which is what makes
 * order bumps and one-click upsells possible at all.
 *
 * Two rules shape everything below.
 *
 * The first is that this page never decides what anything costs. Every figure
 * comes from `/quote` or from the checkout response, both of which run the same
 * server-side arithmetic the charge itself uses. A total assembled in the
 * browser would eventually disagree with the one Stripe is handed, and the
 * customer would be the one to find out.
 *
 * The second is that the commitment is stated in words before the button, not
 * only in figures. Someone who believes they are paying $1,250 and then watches
 * $3,750 leave their account over three months does not file a support ticket.
 * They file a chargeback.
 */
export default function Checkout() {
  const { offerSlug = "" } = useParams<{ offerSlug: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [offer, setOffer] = useState<PublicOffer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  /* ---- sale deadline (sheet row 250) ---- */

  // The offer's own deadline: one clock for the whole offer, the same whichever
  // price option is chosen (a price option's own closing date never moves it).
  // Held beside `offer` because it is stamped with when it arrived, so the
  // timer compares the server's clock with the right moment on this device
  // even if the banner mounts later. When the countdown reaches zero and the
  // server says the sale is still on, the whole offer is replaced with the
  // fresh answer (see `deadlineReached`), not only this.
  const [saleClock, setSaleClock] = useState<{ deadline: OfferDeadlineInfo | null; receivedAtMs: number }>({
    deadline: null,
    receivedAtMs: 0,
  });
  const deadline = saleClock.deadline;
  const setDeadline = useCallback(
    (next: OfferDeadlineInfo | null) => setSaleClock({ deadline: next, receivedAtMs: Date.now() }),
    [],
  );
  // The sale is over and there is nowhere to send the visitor.
  const [ended, setEnded] = useState(false);
  // True from the moment an order is being opened: that buyer started before
  // the deadline and is allowed to finish paying, so the page stays put.
  const orderInFlight = useRef(false);
  // The countdown reached zero while a submit was running, so the check waited.
  const expiryDeferred = useRef(false);
  // How many times each deadline has been checked at zero, so it cannot loop.
  const expiryChecks = useRef<{ endsAt: string; count: number }>({ endsAt: "", count: 0 });
  const recheckTimer = useRef<number | undefined>(undefined);
  // One line carried over by the redirect from an offer that has just ended.
  const arrivalNotice = (location.state as { notice?: unknown } | null)?.notice;

  // Read through refs so the callbacks below keep one identity for the life of
  // the page: the load effect depends on them and must only re-run for a new offer.
  const navigateRef = useRef(navigate);
  const slugRef = useRef(offerSlug);
  // How many closed offers in a row sent the visitor on to reach this page.
  const closedHops = Number((location.state as { closedHops?: unknown } | null)?.closedHops) || 0;
  const closedHopsRef = useRef(closedHops);
  useEffect(() => {
    navigateRef.current = navigate;
    slugRef.current = offerSlug;
    closedHopsRef.current = closedHops;
  });

  const offerClosed = useCallback((redirectTo: string) => {
    const target = redirectTo.split(/[?#]/)[0];
    // A destination that is this very page would only bounce the visitor back
    // into the same refusal, so it counts as no destination. So does a chain of
    // closed offers that point at one another: after a few hops it stops here.
    if (redirectTo && target !== window.location.pathname && closedHopsRef.current < MAX_CLOSED_HOPS) {
      navigateRef.current(redirectTo, {
        replace: true,
        state: { notice: OFFER_ENDED_NOTICE, closedHops: closedHopsRef.current + 1 },
      });
      return;
    }
    setEnded(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setOffer(null);
    setLoadError(null);
    setDeadline(null);
    setEnded(false);
    orderInFlight.current = false;
    expiryDeferred.current = false;

    commerceApi
      .getOffer(offerSlug, new URLSearchParams(window.location.search).get("option"))
      .then((result) => {
        if (cancelled) return;
        setOffer(result);
        setDeadline(result.deadline ?? null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isOfferClosed(err)) {
          offerClosed(closedRedirect(err));
          return;
        }
        setLoadError(
          commerceErrorMessage(err, "We couldn't open this checkout. Please try again.")
        );
      });

    return () => {
      cancelled = true;
      window.clearTimeout(recheckTimer.current);
    };
  }, [offerSlug, offerClosed, setDeadline]);

  /**
   * The countdown reached zero: ask the server, quietly, whether the sale has
   * really closed. The form stays mounted while it asks, so a card half typed
   * is not thrown away on the strength of a browser timer.
   */
  const deadlineReached = useCallback(() => {
    const endsAt = deadline?.endsAt ?? "";
    if (expiryChecks.current.endsAt !== endsAt) expiryChecks.current = { endsAt, count: 0 };
    if (orderInFlight.current) {
      // Looked at again by the form if that submit ends without an order.
      expiryDeferred.current = true;
      return;
    }
    expiryDeferred.current = false;
    if (expiryChecks.current.count >= 2) return;
    expiryChecks.current.count += 1;
    const slug = offerSlug;

    commerceApi
      .getOffer(slug, new URLSearchParams(window.location.search).get("option"))
      .then((fresh) => {
        if (slug !== slugRef.current || orderInFlight.current) return;
        // The whole offer, not only its deadline: whatever else changed at that
        // moment (a price option that closed, a price the owner edited) reaches
        // the form too. What the buyer has typed is the form's own state and
        // stays; if the chosen price is gone the form moves to the first left.
        setOffer(fresh);
        const next = fresh.deadline ?? null;
        if (next?.endsAt !== endsAt) {
          // The owner extended or removed the deadline: carry on with the new one.
          setDeadline(next);
          return;
        }
        // Same deadline: the clock is left as it is. Stamping it again would
        // start the timer over at zero and use up the checks below.
        // Still open by the server's clock, which is the one that counts. One
        // more look a few seconds on; after that the server's own refusal of a
        // late order is the backstop.
        window.clearTimeout(recheckTimer.current);
        recheckTimer.current = window.setTimeout(deadlineReached, 5000);
      })
      .catch((err: unknown) => {
        if (slug !== slugRef.current || orderInFlight.current) return;
        if (isOfferClosed(err)) offerClosed(closedRedirect(err));
        // Any other failure changes nothing on a page that is still usable.
      });
  }, [deadline?.endsAt, offerClosed, offerSlug, setDeadline]);

  const sale = useMemo<CheckoutSale>(
    () => ({
      deadline,
      deadlineReceivedAtMs: saleClock.receivedAtMs,
      onExpire: deadlineReached,
      onClosed: offerClosed,
      orderInFlight,
      expiryDeferred,
    }),
    [deadline, saleClock.receivedAtMs, deadlineReached, offerClosed],
  );

  if (ended) {
    return (
      <>
        <Seo title="Offer ended - Boss Clinician" />
        <CheckoutShell>
          <GlassCard
            accent="plum"
            interactive={false}
            className="mx-auto max-w-xl px-6 py-10 text-center sm:px-10"
          >
            <h1 className="font-display text-[1.8rem] leading-tight text-white">
              This offer has ended
            </h1>
            <p className="copy-luxe mt-4">
              The sale for this offer has closed, so it can no longer be bought here. Everything
              available right now is in the store.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <LuxeButton variant="foil" to="/store" className="min-h-[44px]">
                Visit the store
              </LuxeButton>
              <LuxeButton variant="outline" to="/contact" className="min-h-[44px]">
                Get in touch
              </LuxeButton>
            </div>
          </GlassCard>
        </CheckoutShell>
      </>
    );
  }

  if (loadError !== null) {
    return (
      <>
        <Seo title="Checkout - Boss Clinician" />
        <CheckoutShell>
          <GlassCard
            accent="plum"
            interactive={false}
            className="mx-auto max-w-xl px-6 py-10 text-center sm:px-10"
          >
            <h1 className="font-display text-[1.8rem] leading-tight text-white">
              This checkout isn't available
            </h1>
            <p className="copy-luxe mt-4">{loadError}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <LuxeButton variant="foil" to="/courses" className="min-h-[44px]">
                Browse the courses
              </LuxeButton>
              <LuxeButton variant="outline" to="/contact" className="min-h-[44px]">
                Get in touch
              </LuxeButton>
            </div>
          </GlassCard>
        </CheckoutShell>
      </>
    );
  }

  if (offer === null) {
    return (
      <>
        <Seo title="Checkout - Boss Clinician" />
        <CheckoutShell>
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-[40vh] items-center justify-center gap-3 text-orchid-dim"
          >
            <Loader2 aria-hidden className="h-5 w-5 animate-spin text-gold" />
            Opening your checkout…
          </div>
        </CheckoutShell>
      </>
    );
  }

  return (
    <>
      <Seo
        title={`${offer.title} - Checkout - Boss Clinician`}
        // The description is the whole checkout pitch now (Markdown, photos and
        // all); the meta tag only wants its opening words, as plain text.
        description={checkoutPlainText(offer.description).slice(0, 160) || `Complete your order for ${offer.title}.`}
      />
      <CheckoutShell>
        {typeof arrivalNotice === "string" && arrivalNotice !== "" && (
          <div role="status" className="mx-auto mb-5 max-w-5xl">
            <Notice tone="gold">{arrivalNotice}</Notice>
          </div>
        )}
        <CheckoutExperience
          offer={(offerSlug === "therapist-niche-clarity-accelerator" || offerSlug === "not-everyones-therapist-review")
            ? { ...offer, initialCouponCode: new URLSearchParams(location.search).get("coupon")?.trim().slice(0, 80) }
            : offer}
          sale={sale}
        />
      </CheckoutShell>
    </>
  );
}

/** Shown on the page a visitor is sent to when the offer they opened has closed. */
const OFFER_ENDED_NOTICE = "That offer has ended. Here is the current offer.";
/** Closed offers pointing at each other must not bounce a visitor for ever. */
const MAX_CLOSED_HOPS = 2;

/**
 * What `/checkout/:offerSlug` hands the form so a sale deadline can be acted on.
 *
 * Only that page passes it. The cart, the Club checkout and the admin preview
 * mount `CheckoutExperience` without it and behave exactly as they did: the
 * banner is drawn if their offer carries a deadline, and nothing redirects.
 */
export interface CheckoutSale {
  /** The deadline to count down to, kept current by the page. */
  deadline: OfferDeadlineInfo | null;
  /** `Date.now()` when that deadline reached this browser. */
  deadlineReceivedAtMs: number;
  /** The countdown reached zero. */
  onExpire: () => void;
  /** The server refused a new order because the sale has ended. */
  onClosed: (redirectTo: string) => void;
  /** Set while an order is being opened or has been opened on this page. */
  orderInFlight: { current: boolean };
  /** Set when zero was reached during a submit, so the check is owed. */
  expiryDeferred: { current: boolean };
}

export function CheckoutShell({ children }: { children: ReactNode }) {
  // The admin's checkout preview takes no payments, so the test-card hint
  // would only be telling the owner to type a card into a form that ignores it.
  const preview = useCheckoutPreview();
  // This route is declared outside `Layout`, which is what normally supplies
  // `theme-luxe`. Without that ancestor none of the themed colour variables —
  // dark or light — reach the page, so the shell carries the class itself.
  return (
    <div className="theme-luxe flex min-h-screen flex-col bg-night-deep">
      <Section
        surface="deep"
        space="md"
        aurora="mixed"
        auroraIntensity={0.6}
        seam={false}
        aria-label="Checkout"
      >
        {stripeTestMode() && !preview && (
          <div role="status" className="mx-auto mb-8 max-w-5xl rounded-xl border border-gold/40 bg-gold/10 px-5 py-4 text-center text-sm text-gold">
            Test checkout — no real money will be charged. Use Stripe test card 4242 4242 4242 4242 with any future expiry and any three-digit CVC.
          </div>
        )}
        {children}
      </Section>
    </div>
  );
}

/* ── Stripe context ─────────────────────────────────────────────────────── */

type ElementsMode = "payment" | "subscription" | "setup";

/**
 * Which kind of Stripe object this offer will end up creating.
 *
 * Fixed for the life of the page, and deliberately so: the Elements instance
 * cannot change mode without being torn down, and tearing it down in the middle
 * of a checkout would empty the card field the buyer had already filled in.
 */
function elementsModeFor(offer: PublicOffer): ElementsMode {
  const { pricingType, trialDays } = offer.billing;
  if (pricingType !== "subscription" && pricingType !== "payment_plan") return "payment";
  // A trial has nothing to charge today, so Stripe hands back a SetupIntent and
  // the Element collects a card rather than a payment.
  return trialDays > 0 ? "setup" : "subscription";
}

/**
 * Holds the amount the Payment Element is showing, which the form below reports
 * up whenever the quote changes.
 *
 * It lives here rather than inside the form because `Elements` needs it as an
 * option, and the form needs `useStripe`/`useElements`, which only exist inside
 * `Elements`.
 */
export function CheckoutExperience({ offer, sale }: { offer: PublicOffer; sale?: CheckoutSale }) {
  // The page's own copy of the deadline when it keeps one, else the offer's.
  const saleDeadline = sale ? sale.deadline : (offer.deadline ?? null);
  const [pricingOptionId, setPricingOptionId] = useState<number | null>(() => {
    // /lounge sends ?membership=monthly|annual so the buyer lands on what they picked.
    const wanted = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("membership");
    const picked = wanted && offer.pricingOptions?.find((option) => Boolean(option.billing.minimumMonths) === (wanted === "monthly"));
    return picked ? picked.id : offer.selectedPricingOptionId;
  });
  const selectedPricing = offer.pricingOptions.find((option) => option.id === pricingOptionId)
    ?? offer.pricingOptions[0];
  const pricedOffer = useMemo(
    () => ({ ...offer, currency: selectedPricing.currency, amountCents: selectedPricing.amountCents, billing: selectedPricing.billing, quote: selectedPricing.quote }),
    [offer, selectedPricing],
  );
  const mode = useMemo(() => elementsModeFor(pricedOffer), [pricedOffer]);
  const [amountCents, setAmountCents] = useState(selectedPricing.quote.totalCents);
  // A preview never loads Stripe.js: it takes no payment, and the admin host's
  // CSP would refuse the script anyway. `<Elements stripe={null}>` is allowed.
  const preview = useCheckoutPreview();
  const stripePromise = useMemo(() => (preview ? null : getStripe()), [preview]);
  // The Payment Element is an iframe, so the site theme has to be handed to it.
  // `<Elements>` forwards a changed `appearance` through `elements.update`, so a
  // theme toggle repaints the card field without remounting (and emptying) it.
  const siteTheme = useSiteTheme();

  // Keyed on the option and its list total, not on the object: the page hands
  // over a fresh offer when a sale countdown reaches zero, and an unchanged
  // price must not put the list total back over a couponed one.
  const selectedPricingId = selectedPricing.id;
  const selectedListTotalCents = selectedPricing.quote.totalCents;
  useEffect(() => setAmountCents(selectedListTotalCents), [selectedPricingId, selectedListTotalCents]);

  function choosePricingOption(option: PublicPricingOption) {
    setAmountCents(option.quote.totalCents);
    setPricingOptionId(option.id);
  }

  const options = useMemo<StripeElementsOptions>(() => {
    const currency = (selectedPricing.currency || "usd").toLowerCase();
    const appearance = appearanceForTheme(siteTheme);
    if (mode === "setup") {
      return { mode: "setup", currency, setupFutureUsage: "off_session", appearance };
    }
    if (mode === "subscription") {
      return { mode: "subscription", currency, amount: Math.max(amountCents, 1), appearance };
    }
    return {
      mode: "payment",
      currency,
      // Stripe rejects a zero amount, and a fully discounted order never reaches
      // confirmation anyway — the server settles it without a charge.
      amount: Math.max(amountCents, 1),
      // Mirrors what the server puts on the PaymentIntent. A mismatch here is
      // refused at confirmation time, and keeping the card on file is what makes
      // the upsell one click instead of a second card entry. Per method rather
      // than for the whole intent, so buy-now-pay-later methods that cannot be
      // saved (Klarna, Afterpay/Clearpay) still appear when they are switched
      // on in the Stripe Dashboard.
      paymentMethodOptions: {
        card: { setup_future_usage: "off_session" },
        link: { setup_future_usage: "off_session" },
      },
      appearance,
    };
  }, [mode, amountCents, selectedPricing.currency, siteTheme]);

  if (usesInvitationGate(offer, Boolean(preview))) return <InvitationRequiredNotice offerSlug={offer.slug} />;
  // Lounge VIP with all six seats filled: the waitlist, not a payment form (the server refuses the sale too).
  if (offer.seatPricing && !offer.seatPricing.purchasable) return <LoungeVipWaitlist seatPricing={offer.seatPricing} />;

  return (
    <div className="space-y-5">
      {/* Mounted whenever there is a deadline, even with the banner switched
          off (it then draws nothing), so reaching zero is still noticed. */}
      {saleDeadline && (
        <OfferCountdown
          deadline={saleDeadline}
          receivedAtMs={sale?.deadlineReceivedAtMs}
          onExpire={sale?.onExpire}
          className="mx-auto max-w-5xl"
        />
      )}
      {offer.seatPricing && <LoungeSeatNotice slug={offer.slug} seatPricing={offer.seatPricing} />}
      {offer.pricingOptions.length > 1 && (
        <GlassCard accent="plum" interactive={false} className="mx-auto max-w-5xl p-4 sm:p-5">
          <fieldset>
            <legend className="px-1 text-sm font-semibold text-white">Choose your option</legend>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {offer.pricingOptions.map((option) => {
                // The price the form is charging. A refreshed offer may no longer
                // list the one first chosen (it closed on its own date); the form
                // has then moved to the first one left, and so does this mark.
                const selected = option.id === selectedPricing.id;
                return (
                  <label key={option.id ?? "base"} className={cn(
                    "flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors",
                    selected ? "border-gold bg-gold/10" : "border-white/10 bg-white/[0.02] hover:border-white/25",
                  )}>
                    <input type="radio" name="pricing-option" checked={selected} onChange={() => choosePricingOption(option)} className="size-4 accent-[#c9a46a]" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-white">
                        {option.label}
                        {option.recommended && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[0.65rem] uppercase tracking-wide text-gold">Recommended</span>}
                      </span>
                      <span className="mt-0.5 block text-sm text-orchid-faint">
                        {(() => {
                          const words = describeBilling({ billing: option.billing, amountCents: option.amountCents, currency: option.currency, coupon: null, hasBumps: false });
                          return words.commitment || words.detail || words.badge;
                        })()}
                      </span>
                    </span>
                    {/* A one-payment option's words never say the price, so it is
                        shown beside them: two options side by side are chosen on it. */}
                    {(option.billing.pricingType === "one_time" || option.billing.pricingType === "free") && (
                      <span className="shrink-0 self-start pt-0.5 text-lg font-bold tabular-nums text-white">
                        {option.billing.pricingType === "free" || option.amountCents === 0
                          ? "Free"
                          : formatCurrency(option.amountCents, option.currency)}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          </fieldset>
        </GlassCard>
      )}
      <Elements key={`${pricingOptionId ?? "base"}:${mode}`} stripe={stripePromise} options={options}>
        <CheckoutForm offer={pricedOffer} pricingOption={selectedPricing} mode={mode} onAmountChange={setAmountCents} sale={sale} />
      </Elements>
    </div>
  );
}

/* ── The form ───────────────────────────────────────────────────────────── */

interface CheckoutFormProps {
  offer: PublicOffer;
  pricingOption: PublicPricingOption;
  mode: ElementsMode;
  onAmountChange: (cents: number) => void;
  sale?: CheckoutSale;
}

function CheckoutForm({ offer, pricingOption, mode, onAmountChange, sale }: CheckoutFormProps) {
  const navigate = useNavigate();
  const stripe = useStripe();
  const elements = useElements();
  const { member } = useMember();
  const reduce = useReducedMotion();
  // Set only under the admin's "Preview checkout": every call below that would
  // leave the browser (abandoned capture, checkout, Stripe) is short-circuited.
  const preview = useCheckoutPreview();

  const { orderForm, billing } = offer;
  const currency = offer.currency || "usd";

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [isGift, setIsGift] = useState(false);
  const [giftRecipientEmail, setGiftRecipientEmail] = useState("");
  const [giftMessage, setGiftMessage] = useState("");
  const [checkoutSettings, setCheckoutSettings] = useState<Record<string, unknown>>({});
  // PayPal is offered only when the server says it is fully configured; any
  // failure to ask leaves the page exactly as it was without PayPal.
  const [paypal, setPaypal] = useState<{ enabled: boolean; sandbox: boolean }>({ enabled: false, sandbox: false });
  useEffect(() => {
    if (preview) return;
    void commerceApi.paypalConfig()
      .then(config => setPaypal({ enabled: config.enabled, sandbox: config.environment === "sandbox" }))
      .catch(() => setPaypal({ enabled: false, sandbox: false }));
  }, [preview]);
  useEffect(() => {
    // The admin host does not serve /api/settings; the preview brings the same allow-listed values.
    if (preview) { setCheckoutSettings(preview.checkoutSettings); return; }
    void api.settings().then(settings => setCheckoutSettings((settings.checkout ?? {}) as Record<string, unknown>)).catch(() => undefined);
  }, [preview]);
  const [address, setAddress] = useState<AddressValue>(EMPTY_ADDRESS);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [couponCode, setCouponCode] = useState(offer.initialCouponCode ?? "");
  const [selectedBumps, setSelectedBumps] = useState<number[]>([]);
  const [pwywInput, setPwywInput] = useState(() =>
    billing.pricingType === "pwyw" ? centsToInput(billing.minAmountCents ?? 0) : ""
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [hasExpressPaymentMethods, setHasExpressPaymentMethods] = useState(false);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const requirements = useCheckoutRequirements({ offer, pricingType: pricingOption.billing.pricingType, pricingOptionId: pricingOption.id, preview: Boolean(preview) });
  const invitedEmail = requirements.invitedEmail;
  useEffect(() => {
    if (invitedEmail) setEmail(invitedEmail);
  }, [invitedEmail]);

  // A signed-in buyer's own address is what the server will bill against
  // whatever the form says, so the field shows it rather than pretending to
  // accept another one.
  const signedInEmail = member?.email ?? "";
  useEffect(() => {
    if (signedInEmail) setEmail(signedInEmail);
  }, [signedInEmail]);
  // A signed-in buyer's email box is locked, so it never blurs: opening the
  // checkout is the moment they started one, for the abandoned-checkout email.
  useEffect(() => {
    if (signedInEmail) captureEmail(signedInEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedInEmail]);
  useEffect(() => {
    if (member?.name) setName((current) => (current === "" ? member.name : current));
  }, [member?.name]);

  const pwywAmountCents = billing.pricingType === "pwyw" ? inputToCents(pwywInput) : undefined;

  // A card number typed into the code box is never sent anywhere.
  const couponLooksLikeCard = looksLikeCardNumber(couponCode);
  const quoteState = useOfferQuote(offer.slug, offer.quote, {
    cartItems: offer.cartItems,
    pricingOptionId: pricingOption.id,
    couponCode: couponLooksLikeCard ? "" : couponCode,
    bumpProductIds: selectedBumps,
    pwywAmountCents,
    taxAddress: orderForm.collectTax
      ? { country: address.country, state: address.state, postalCode: address.postalCode }
      : undefined,
  }, preview?.quote);

  const { quote } = quoteState;
  const recurring = billing.pricingType === "subscription" || billing.pricingType === "payment_plan";
  const paymentRequired = recurring || quote.totalCents > 0;
  const paymentUnavailable = paymentRequired && !stripeConfigured();

  // A code on a deposit plan reduces the remaining balance: the plan the buyer
  // agrees to is then the server's reduced one, not the option's list plan.
  const planBilling = quoteState.balanceBilling ?? billing;
  const wording = useMemo(
    () =>
      describeBilling({
        billing: planBilling,
        amountCents: planBilling.installmentCents ?? offer.amountCents,
        currency,
        coupon: quoteState.coupon,
        hasBumps: selectedBumps.length > 0,
      }),
    [planBilling, offer.amountCents, currency, quoteState.coupon, selectedBumps.length]
  );

  useEffect(() => {
    onAmountChange(quote.totalCents);
  }, [quote.totalCents, onAmountChange]);

  /* ---- abandoned capture ---- */

  const captured = useRef(false);
  function captureEmail(address: string = email) {
    // A preview is the owner typing into her own form, not a lead; "view as
    // member" is the owner looking through someone else's eyes, not that member
    // starting a checkout.
    if (preview || member?.impersonatedBy != null) return;
    const value = address.trim();
    if (captured.current || !EMAIL_PATTERN.test(value)) return;
    captured.current = true;
    // Fire and forget, in every sense: it cannot reject, and nothing waits on it.
    for (const item of offer.cartItems ?? [{slug:offer.slug}]) void commerceApi.captureAbandoned(item.slug, value, (name || member?.name || "").trim().split(/\s+/)[0] || undefined);
  }

  /* ---- editing ---- */

  const locked = submitting;

  function toggleBump(productId: number) {
    setSelectedBumps((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId]
    );
  }

  function setCustomValue(key: string, value: string) {
    setCustomValues((current) => ({ ...current, [key]: value }));
    setCustomErrors((current) => (current[key] ? { ...current, [key]: "" } : current));
  }

  /* ---- validation ---- */

  function validate(): boolean {
    const next: Record<string, string> = {};
    const nextCustom: Record<string, string> = {};

    if (!EMAIL_PATTERN.test(email.trim())) {
      next.email = "Enter the email address your access should go to.";
    }
    if (isGift && !EMAIL_PATTERN.test(giftRecipientEmail.trim())) next.giftRecipientEmail = "Enter the recipient's email address.";
    if (name.trim() === "") {
      next.name = "Enter your name.";
    }
    if (orderForm.collectPhone && phone.trim() === "") {
      next.phone = "Enter a phone number.";
    }
    if (orderForm.collectAddress) {
      if (address.line1.trim() === "") next.line1 = "Enter your street address.";
      if (address.country.trim() === "") next.country = "Choose your country.";
    }
    if (orderForm.requireTerms && !acceptedTerms) {
      next.terms = "Please accept the terms to continue.";
    }
    if (billing.pricingType === "pwyw") {
      const minimum = billing.minAmountCents ?? 0;
      if (pwywAmountCents === undefined) {
        next.pwyw = "Enter the amount you'd like to pay.";
      } else if (pwywAmountCents < minimum) {
        next.pwyw = `The minimum for this one is ${formatCurrency(minimum, currency)}.`;
      }
    }
    for (const field of orderForm.customFields) {
      if (!field.required) continue;
      const value = (customValues[field.key] ?? "").trim();
      if (value === "" || (field.type === "checkbox" && value !== CHECKBOX_YES)) {
        nextCustom[field.key] = `${field.label || field.key} is required.`;
      }
    }

    setErrors(next);
    setCustomErrors(nextCustom);
    const requirementsMet = requirements.validate();
    return requirementsMet && Object.keys(next).length === 0 && Object.keys(nextCustom).length === 0;
  }

  /* ---- submission ---- */

  const payload: CheckoutInput = {
    cartItems: offer.cartItems,
    pricingOptionId: pricingOption.id,
    email: email.trim(),
    name: name.trim(),
    ...(isGift && !recurring ? { giftRecipientEmail: giftRecipientEmail.trim(), giftMessage: giftMessage.trim() } : {}),
    ...(orderForm.collectPhone || phone.trim() ? { phone: phone.trim() } : {}),
    ...(orderForm.collectAddress
      ? {
          address: {
            line1: address.line1.trim(),
            ...(address.line2.trim() ? { line2: address.line2.trim() } : {}),
            ...(address.city.trim() ? { city: address.city.trim() } : {}),
            ...(address.state.trim() ? { state: address.state.trim() } : {}),
            ...(address.postalCode.trim() ? { postalCode: address.postalCode.trim() } : {}),
            country: address.country.trim(),
          },
        }
      : {}),
    ...(orderForm.customFields.length > 0 ? { customFields: collectAnswers(customValues) } : {}),
    ...(couponCode.trim() && !couponLooksLikeCard ? { couponCode: couponCode.trim() } : {}),
    ...(selectedBumps.length > 0 ? { bumpProductIds: selectedBumps } : {}),
    ...(pwywAmountCents !== undefined ? { pwywAmountCents } : {}),
    ...(orderForm.requireTerms ? { acceptedTerms } : {}),
    ...requirements.payload,
  };

  /**
   * The order already opened for exactly this basket.
   *
   * A declined card leaves a usable PaymentIntent behind, so a second attempt
   * confirms the same one rather than opening a second order and a second charge
   * against the customer's bank.
   */
  const opened = useRef<{ signature: string; result: CheckoutResult } | null>(null);
  const signature = JSON.stringify([payload, quote.totalCents]);

  async function handleSubmit(event?: FormEvent<HTMLFormElement>, wallet?: StripeExpressCheckoutElementConfirmEvent, provider: "stripe" | "paypal" = "stripe") {
    event?.preventDefault();
    if (submitting) { wallet?.paymentFailed({reason:"fail"}); return; }

    // Preview: the buyer's own field checks run, so the owner can see what a
    // missing answer says, and then nothing is sent — no order, no contact, no
    // PaymentIntent. This return is before every request in this function.
    if (preview) {
      wallet?.paymentFailed({ reason: "fail" });
      setPaymentError(null);
      setFormNotice(validate() ? null : "Please check the highlighted fields and try again.");
      setPreviewNotice(PREVIEW_SUBMIT_NOTICE);
      return;
    }

    if (quoteState.pending || quoteState.error) {
      setFormNotice(quoteState.error || "One moment — we're updating your total.");
      wallet?.paymentFailed({reason:"fail"});
      return;
    }
    setFormNotice(null);
    setPaymentError(null);

    if (!validate()) {
      setFormNotice("Please check the highlighted fields and try again.");
      return;
    }

    // An autofilled email never blurs either. Once per page, so a declined
    // card or a closed 3-D Secure window still leaves a cart to remind about;
    // a purchase that completes stops the reminders as before.
    captureEmail();

    setSubmitting(true);
    // An order is being opened: if the sale deadline passes from here on, this
    // buyer is left to finish rather than being sent away mid-payment.
    if (sale) sale.orderInFlight.current = true;
    try {
      if (paymentRequired && provider === "stripe") {
        if (!stripe || !elements) {
          setPaymentError("The payment form is still loading. Give it a second and try again.");
          return;
        }
        // Deferred confirmation: the Element has to validate and tokenise before
        // the server is asked to create anything, or a declined card leaves an
        // order behind for a payment that was never attempted.
        const submitted = await elements.submit();
        if (submitted.error) {
          setPaymentError(submitted.error.message ?? "Please check your payment details.");
          return;
        }
      }

      const providerSignature = `${signature}:${provider}`;
      let checkout = opened.current?.signature === providerSignature ? opened.current.result : null;
      if (!checkout) {
        checkout = await commerceApi.createCheckout(offer.slug, { ...payload, paymentProvider: provider });
        opened.current = { signature: providerSignature, result: checkout };
      }
      if (provider === "paypal") {
        if (!checkout.paypalApproveUrl) throw new Error("PayPal approval is unavailable for this order.");
        // The receipt token stays in this tab and never rides through PayPal's
        // redirect. The return page also needs where to send the buyer after.
        try {
          sessionStorage.setItem(`bc-paypal-order-${checkout.orderId}`, JSON.stringify({
            orderToken: checkout.orderToken,
            offerSlug: offer.slug,
            kind: checkout.paypalKind ?? "order",
            redirectUrl: offer.redirectUrl || null,
            isCart: Boolean(offer.cartItems),
          }));
        } catch {
          throw new Error("Your browser blocked this tab's storage, which PayPal checkout needs. Please pay by card instead.");
        }
        window.location.assign(checkout.paypalApproveUrl);
        return;
      }

      if (checkout.requiresPayment && checkout.clientSecret) {
        if (!stripe || !elements) {
          setPaymentError("The payment form is still loading. Give it a second and try again.");
          return;
        }

        const confirmParams = {
          return_url: `${window.location.origin}${successPath(checkout)}`,
          payment_method_data: {
            billing_details: {
              name: payload.name,
              email: payload.email,
              ...(payload.phone ? { phone: payload.phone } : {}),
              ...(payload.address
                ? {
                    address: {
                      line1: payload.address.line1 ?? "",
                      line2: payload.address.line2 ?? "",
                      city: payload.address.city ?? "",
                      state: payload.address.state ?? "",
                      postal_code: payload.address.postalCode ?? "",
                      country: payload.address.country ?? "",
                    },
                  }
                : {}),
            },
          },
        };

        const outcome =
          checkout.clientSecretType === "setup_intent"
            ? await stripe.confirmSetup({
                elements,
                clientSecret: checkout.clientSecret,
                confirmParams,
                redirect: "if_required",
              })
            : await stripe.confirmPayment({
                elements,
                clientSecret: checkout.clientSecret,
                confirmParams,
                redirect: "if_required",
              });

        if (outcome.error) {
          // The order stays open on purpose, so trying a different card is a
          // second attempt at the same purchase rather than a second purchase.
          setPaymentError(
            outcome.error.message ??
              "That payment didn't go through. Please check your card details or try another card."
          );
          return;
        }
      }

      wallet = undefined;
      // The money has moved. Nothing from here on may throw the buyer into the
      // catch below, which would show "that payment didn't go through" over a
      // card that went through and never navigate them to their receipt.
      // `writeCart` is the one unguarded storage call on this page — every other
      // one wraps its own try/catch — and localStorage rejects a write once the
      // origin is at quota, which the chat widget's untrimmed history can reach.
      // A stale cart is a cosmetic problem; a stranded paid customer is not.
      if (offer.cartItems) {
        try {
          writeCart([]);
        } catch {
          // Left for the cart page to reconcile against what they now own.
        }
      }
      finish(checkout);
    } catch (err) {
      // The sale closed before this order could be opened. Nothing was charged:
      // the server refuses before it creates anything. On the offer's own page
      // the visitor goes where a latecomer goes; the cart keeps its inline error.
      if (sale && !offer.cartItems && opened.current === null && isOfferClosed(err)) {
        sale.orderInFlight.current = false;
        sale.expiryDeferred.current = false;
        sale.onClosed(closedRedirect(err));
        return;
      }
      setPaymentError(commerceErrorMessage(err));
    } finally {
      wallet?.paymentFailed({ reason: "fail" });
      setSubmitting(false);
      // Stays set once an order exists, so its buyer can retry a declined card.
      if (sale) {
        sale.orderInFlight.current = opened.current !== null;
        // The deadline passed during a submit that opened no order (a card
        // field error, say): run the check that waited for it.
        if (opened.current === null && sale.expiryDeferred.current) sale.onExpire();
      }
    }
  }

  function finish(checkout: CheckoutResult) {
    const receipt = { orderId: checkout.orderId, orderToken: checkout.orderToken };
    rememberReceipt(offer.slug, receipt);

    const firstUpsell = offer.upsells[0];
    if (firstUpsell) {
      navigate(`/checkout/${offer.slug}/upsell/${firstUpsell.step}`, { state: receipt });
      return;
    }
    // An offer can name its own thank-you page, which is often somewhere else
    // entirely — a community invite, a booking link, a members' area.
    if (offer.redirectUrl) {
      window.location.assign(offer.redirectUrl);
      return;
    }
    navigate(successPath(receipt));
  }

  /* ---- render ---- */

  // PayPal sells every offer type in US dollars. A PayPal order skips the
  // one-click upsell (it needs a saved card) and goes straight to its receipt.
  const showPayPal = paypal.enabled && !preview && paymentRequired && currency.toLowerCase() === "usd" && !billing.minimumMonths;

  const buttonLabel = submitting
    ? "Processing…"
    : !paymentRequired
      ? "Get instant access"
      : wording.nothingDueToday
        ? "Start my free trial"
        : (loungeButtonLabel(offer.slug, quote.formatted.total) ?? `Pay ${quote.formatted.total}`);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start lg:gap-12">
      {/* The summary leads on a phone, where it is collapsed to a single line,
          and sits beside the form on a desktop. */}
      <motion.aside
        initial={reduce ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE_LUXE }}
        className="order-1 lg:order-2"
        aria-label="Order summary"
      >
        <OrderSummary offer={offer} state={quoteState} wording={wording} />
      </motion.aside>

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: reduce ? 0 : 0.08, ease: EASE_LUXE }}
        className="order-2 min-w-0 lg:order-1"
      >
        <span className="eyebrow-luxe">Secure checkout</span>
        <h1 className="text-balance font-display text-[1.9rem] font-normal leading-[1.14] text-white sm:text-[2.5rem]">
          {offer.checkoutHeadline || offer.title}
        </h1>
        {offer.description && <CheckoutMarkdown text={offer.description} className="mt-4 max-w-xl text-pretty" />}
        {/* Shown in the preview as buyers see them, but inert there: the cart
            lives on the public site and the preview may not write to it. */}
        {!offer.cartItems && !offer.checkoutRequirements && ["one_time","free"].includes(billing.pricingType) && <div className="mt-4 flex flex-wrap gap-4 text-sm text-gold">
          <button type="button" className="underline underline-offset-4" onClick={()=>{if(preview){setPreviewNotice(PREVIEW_CART_NOTICE);return;}addToCart({slug:offer.slug,pricingOptionId:pricingOption.id,bumpProductIds:selectedBumps});navigate('/cart');}}>Add to cart</button>
          <Link to="/cart" onClick={(e)=>{if(preview){e.preventDefault();setPreviewNotice(PREVIEW_CART_NOTICE);}}} className="underline underline-offset-4">View cart</Link>
        </div>}
        {!preview && offer.cartItems && <Link to="/cart" onClick={()=>window.location.assign('/cart')} className="mt-4 inline-block text-sm text-gold underline">Edit cart</Link>}


        {/* Row 266: an offer held once is not sold twice; the form is not drawn
            and the server refuses the order (services/singlePurchase.ts). */}
        {offer.purchaseBlock && (
          <Notice tone="gold" className="mt-6">
            {offer.purchaseBlock.message}{" "}
            <Link to={offer.purchaseBlock.href} className="underline underline-offset-4 hover:text-white">
              {offer.purchaseBlock.linkLabel}
            </Link>
            .
          </Notice>
        )}

        {offer.alreadyOwned && !offer.purchaseBlock && (
          <Notice tone="gold" className="mt-6">
            You already have access to this.{" "}
            <Link to="/account/purchases" className="underline underline-offset-4 hover:text-white">
              Open it from your account
            </Link>{" "}
            rather than buying it again.
          </Notice>
        )}

        {paymentUnavailable && (
          <Notice tone="bad" className="mt-6">
            Card payments aren't switched on yet, so this order can't be completed right now.{" "}
            <Link to="/contact" className="underline underline-offset-4 hover:text-white">
              Let us know
            </Link>{" "}
            and we'll sort it out.
          </Notice>
        )}

        {!offer.purchaseBlock && <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-8">
          <Fieldset legend="Your details">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <LuxeInput
                label="Email address"
                type="email"
                required
                inputMode="email"
                autoComplete="email"
                wrapperClassName="sm:col-span-2"
                value={email}
                error={errors.email}
                disabled={locked || signedInEmail !== "" || Boolean(invitedEmail)}
                hint={
                  signedInEmail !== ""
                    ? "You're signed in, so your order goes to this address."
                    : "Your receipt and access details go here."
                }
                onChange={(e) => setEmail(e.target.value)}
                onBlur={() => captureEmail()}
              />
              <LuxeInput
                label="Full name"
                required
                autoComplete="name"
                wrapperClassName="sm:col-span-2"
                value={name}
                error={errors.name}
                disabled={locked}
                onChange={(e) => setName(e.target.value)}
              />
              {orderForm.collectPhone && (
                <LuxeInput
                  label="Phone number"
                  type="tel"
                  required
                  inputMode="tel"
                  autoComplete="tel"
                  wrapperClassName="sm:col-span-2"
                  value={phone}
                  error={errors.phone}
                  disabled={locked}
                  onChange={(e) => setPhone(e.target.value)}
                />
              )}
            </div>

            {orderForm.collectAddress && (
              <div className="mt-6">
                <p className="mb-4 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-orchid-dim">
                  Billing address
                </p>
                <BillingAddressFields
                  value={address}
                  errors={errors}
                  disabled={locked}
                  onChange={(patch) => setAddress((current) => ({ ...current, ...patch }))}
                />
              </div>
            )}
          </Fieldset>

          {orderForm.allowGifting !== false && !recurring && !requirements.blocksGift && <Fieldset legend="Send as a gift">
            <label className="flex items-center gap-3 text-sm text-orchid"><input type="checkbox" checked={isGift} disabled={locked} onChange={e => setIsGift(e.target.checked)} />Buy this for someone else</label>
            {isGift && <div className="mt-4 space-y-4">
              <LuxeInput label="Recipient's email" type="email" required value={giftRecipientEmail} error={errors.giftRecipientEmail} disabled={locked} onChange={e => setGiftRecipientEmail(e.target.value)} hint="They receive access after payment. Your receipt stays with you." />
              <label className="block text-sm text-orchid">Gift message (optional)<textarea value={giftMessage} maxLength={2000} disabled={locked} onChange={e => setGiftMessage(e.target.value)} className="mt-2 min-h-24 w-full rounded-lg border border-white/20 bg-white/5 p-3" /></label>
            </div>}
          </Fieldset>}

          {orderForm.customFields.length > 0 && (
            <Fieldset legend="A few questions">
              <CustomFieldInputs
                fields={orderForm.customFields}
                values={customValues}
                errors={customErrors}
                disabled={locked}
                onChange={setCustomValue}
              />
            </Fieldset>
          )}

          {offer.bumps.length > 0 && (
            <Fieldset legend={(offer.slug === "therapist-niche-clarity-accelerator" || offer.slug === "not-everyones-therapist-review") ? "Exclusive Checkout Offer" : "Add these too"}>
              <OrderBumps
                bumps={offer.bumps}
                exclusiveWorkbook={(offer.slug === "therapist-niche-clarity-accelerator" || offer.slug === "not-everyones-therapist-review")}
                selected={selectedBumps}
                disabled={locked}
                onToggle={toggleBump}
              />
            </Fieldset>
          )}

          {requirements.active && (
            <Fieldset legend="Before you pay">
              <CheckoutRequirementsPanel state={requirements} offerSlug={offer.slug} disabled={locked} />
            </Fieldset>
          )}

          {/* Above "Payment", away from the card box: a code field sitting on top
              of the card number invited the card number into it. */}
          {checkoutSettings.showCoupons !== false && !billing.minimumMonths && <CouponField
            value={couponCode}
            onChange={setCouponCode}
            pending={!couponLooksLikeCard && quoteState.pending}
            applied={couponLooksLikeCard ? null : quoteState.coupon}
            error={couponLooksLikeCard ? CARD_IN_COUPON : quoteState.couponError}
            discount={quote.discountCents > 0 ? quote.formatted.discount : null}
            appliedMessage={quoteState.balanceDiscount ? `${quoteState.balanceDiscount.code} applied — ${formatCurrency(quoteState.balanceDiscount.discountCents, currency)} off your remaining balance. Today's deposit stays ${formatCurrency(quoteState.balanceDiscount.depositCents, currency)}.` : null}
            disabled={locked}
          />}

          <Fieldset legend={paymentRequired ? "Payment" : "Finish up"}>
            <div className="space-y-6">
              {billing.pricingType === "pwyw" && (
                <LuxeInput
                  label="What would you like to pay?"
                  type="number"
                  inputMode="decimal"
                  min={((billing.minAmountCents ?? 0) / 100).toString()}
                  step="0.01"
                  value={pwywInput}
                  error={errors.pwyw}
                  disabled={locked}
                  hint={
                    billing.minAmountCents && billing.minAmountCents > 0
                      ? `The minimum is ${formatCurrency(billing.minAmountCents, currency)}.`
                      : undefined
                  }
                  onChange={(e) => setPwywInput(e.target.value)}
                />
              )}

              {paymentRequired ? (
                stripeConfigured() && (preview ? (
                  <PreviewPaymentPlaceholder setup={mode === "setup"} />
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
                    <ExpressCheckoutElement
                      options={{buttonHeight: 48, layout: {maxColumns: 2, maxRows: 2}, paymentMethods: {applePay: "auto", googlePay: "auto"}}}
                      onReady={({ availablePaymentMethods }) => {
                        setHasExpressPaymentMethods(Object.values(availablePaymentMethods ?? {}).some(Boolean));
                      }}
                      onClick={(event) => {
                        if (submitting || quoteState.pending || !validate()) {
                          setFormNotice("Complete your details and accept any required terms before opening your wallet.");
                          event.reject();
                        } else event.resolve();
                      }}
                      onConfirm={(event) => { void handleSubmit(undefined, event); }}
                    />
                    <PaymentElement
                      className={hasExpressPaymentMethods ? "mt-4" : undefined}
                      options={paymentElementOptions(orderForm.collectAddress, orderForm.collectPhone, pricingOption.billing.pricingType === "payment_plan")}
                      onChange={() => setPaymentError(null)}
                    />
                    {mode === "setup" && (
                      <p className="mt-4 text-xs leading-relaxed text-orchid-faint">
                        Your card is saved now and charged when the trial ends.
                      </p>
                    )}
                  </div>
                ))
              ) : (
                <Notice tone="gold">
                  There's nothing to pay — finish below and your access is granted straight away.
                </Notice>
              )}

              {offer.cartTerms && offer.cartTerms.length > 0 && <ul className="space-y-2 text-sm text-orchid">
                {offer.cartTerms.map((term,i)=><li key={i}><a className="underline" href={term.url || "/terms"} target="_blank" rel="noreferrer">{term.title}: terms</a></li>)}
              </ul>}
              {orderForm.requireTerms && (
                <TermsCheckbox
                  checked={acceptedTerms}
                  termsUrl={orderForm.termsUrl}
                  error={errors.terms}
                  disabled={locked}
                  onChange={(value) => {
                    setAcceptedTerms(value);
                    if (value) setErrors((current) => ({ ...current, terms: "" }));
                  }}
                />
              )}
            </div>
          </Fieldset>

          {(paymentError || formNotice) && (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-400/40 bg-red-500/[0.08] px-4 py-3.5">
              <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 flex-none text-red-400" />
              <p className="text-sm leading-relaxed text-red-200">{paymentError ?? formNotice}</p>
            </div>
          )}

          {previewNotice && <Notice tone="gold">{previewNotice}</Notice>}

          <div>
            {isCredentialForYouOffer(offer.slug) && (
              <div className="mb-4 space-y-2 text-sm leading-relaxed text-orchid">
                <p>{NO_GUARANTEE_DISCLAIMER}</p>
                <p>{NO_REFUND_POLICY}</p>
              </div>
            )}
            <LuxeButton
              variant="foil"
              size="lg"
              type="submit"
              disabled={submitting || paymentUnavailable}
              className="w-full min-h-[52px]"
              style={checkoutButtonStyle(checkoutSettings)}
            >
              {submitting && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {buttonLabel}
            </LuxeButton>

            {typeof checkoutSettings.termsUrl === "string" && /^https?:\/\//.test(checkoutSettings.termsUrl) && <p className="mt-3 text-center text-xs text-orchid"><a href={checkoutSettings.termsUrl} target="_blank" rel="noreferrer">Terms and conditions</a></p>}
            {/* The commitment restated at the point of no return, because this is
                where someone actually reads it. */}
            {wording.commitment && (
              <p className="mt-4 text-center text-sm leading-relaxed text-orchid">
                {wording.commitment}
              </p>
            )}

            {showPayPal && (
              <div className="mt-6">
                <p aria-hidden className="mb-3 flex items-center gap-3 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-orchid-faint">
                  <span className="h-px flex-1 bg-white/10" />or<span className="h-px flex-1 bg-white/10" />
                </p>
                <button
                  type="button"
                  disabled={submitting || quoteState.pending}
                  onClick={() => void handleSubmit(undefined, undefined, "paypal")}
                  className="w-full min-h-[52px] rounded-xl bg-[#ffc439] px-5 py-3 text-center font-semibold text-[#003087] transition hover:bg-[#f2ba36] disabled:opacity-50"
                >
                  {wording.nothingDueToday ? "Start with PayPal" : "Pay with PayPal"}
                </button>
                <p className="mt-2 text-center text-xs text-orchid-faint">
                  {billing.pricingType === "payment_plan"
                    ? "You'll approve the payment-plan schedule in PayPal. Review the enrollment terms for your full payment commitment."
                    : recurring
                      ? "You'll approve the same schedule in PayPal, and can cancel any time from your account."
                    : "You'll confirm the payment in PayPal, then come straight back here."}
                  {paypal.sandbox && " PayPal sandbox: use a sandbox buyer account."}
                </p>
              </div>
            )}
            <p className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-xs leading-relaxed text-orchid-faint">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck aria-hidden className="h-3.5 w-3.5 shrink-0" />
                {showPayPal ? "Secured by Stripe and PayPal." : "Secured by Stripe."}
              </span>
              {typeof checkoutSettings.supportEmail === "string" && checkoutSettings.supportEmail ? (
                <a href={`mailto:${checkoutSettings.supportEmail}`} className="underline underline-offset-2">Questions? Email us.</a>
              ) : (
                <span>Questions before you buy? We're one email away.</span>
              )}
            </p>

            <p aria-live="polite" className="sr-only">
              {submitting ? "Processing your payment." : ""}
            </p>
          </div>
        </form>}
      </motion.div>
    </div>
  );
}

/* ── Small pieces ───────────────────────────────────────────────────────── */

/**
 * Where the Stripe card form sits, drawn for the admin's preview.
 *
 * The real Payment Element is a Stripe iframe; the preview does not load
 * Stripe.js at all (nothing may be paid here, and the admin host's CSP blocks
 * it), so this keeps the page's shape and says what buyers see in its place.
 */
function PreviewPaymentPlaceholder({ setup }: { setup: boolean }) {
  const field = "flex min-h-[46px] items-center rounded-xl border border-white/10 bg-white/[0.04] px-3.5 text-[0.95rem] text-orchid-faint";
  const label = "mb-1.5 block text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-orchid";
  return (
    <div role="group" aria-label="Card payment (preview)" className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
      <div aria-hidden className="grid grid-cols-2 gap-3">
        <div className="flex min-h-[48px] items-center justify-center rounded-lg bg-white text-sm font-semibold text-black">Apple Pay</div>
        <div className="flex min-h-[48px] items-center justify-center rounded-lg bg-white text-sm font-semibold text-black">Google Pay</div>
      </div>
      <div aria-hidden className="mt-5 space-y-4">
        <div>
          <span className={label}>Card number</span>
          <div className={cn(field, "justify-between")}>
            1234 1234 1234 1234
            <CreditCard className="h-4 w-4" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><span className={label}>Expiration date</span><div className={field}>MM / YY</div></div>
          <div><span className={label}>Security code</span><div className={field}>CVC</div></div>
        </div>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-orchid-faint">
        Preview: buyers see Stripe&apos;s secure card form here (card, Apple Pay, Google Pay). It isn&apos;t loaded in preview, so nothing can be charged.
      </p>
      {setup && (
        <p className="mt-2 text-xs leading-relaxed text-orchid-faint">
          Your card is saved now and charged when the trial ends.
        </p>
      )}
    </div>
  );
}

function Fieldset({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-5 font-display text-xl text-white">{legend}</legend>
      {children}
    </fieldset>
  );
}

function Notice({
  tone,
  className,
  children,
}: {
  tone: "gold" | "bad";
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "rounded-xl border px-4 py-3.5 text-sm leading-relaxed",
        tone === "gold"
          ? "border-gold/30 bg-gold/[0.07] text-gold-bright"
          : "border-red-400/40 bg-red-500/[0.08] text-red-200",
        className,
      )}
    >
      {children}
    </p>
  );
}

function TermsCheckbox({
  checked,
  termsUrl,
  error,
  disabled,
  onChange,
}: {
  checked: boolean;
  termsUrl: string;
  error?: string;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div>
      <label
        className={cn(
          "flex min-h-[2.75rem] cursor-pointer items-start gap-3",
          disabled && "cursor-not-allowed opacity-60",
        )}
      >
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only"
        />
        <span
          aria-hidden
          className={cn(
            "mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-md border transition-colors duration-300 ease-luxe",
            checked
              ? "border-gold bg-gold-foil text-night-deep"
              : error
                ? "border-red-400/60"
                : "border-white/25",
          )}
        >
          {checked && <Check className="h-4 w-4" />}
        </span>
        <span className="text-sm leading-relaxed text-orchid">
          I agree to the{" "}
          {termsUrl ? (
            <a
              href={termsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-gold underline underline-offset-4 hover:text-gold-bright"
            >
              terms of this purchase
            </a>
          ) : (
            <Link
              to="/terms"
              className="text-gold underline underline-offset-4 hover:text-gold-bright"
            >
              terms of this purchase
            </Link>
          )}
          .
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-1 text-xs font-medium text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

/** Only the questions that were answered; the server keeps what it asked for. */
function collectAnswers(values: Record<string, string>): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    const trimmed = value.trim();
    if (trimmed !== "") answers[key] = trimmed;
  }
  return answers;
}

function centsToInput(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

/**
 * Dollars typed into a box, as integer cents.
 *
 * Parsing, not pricing — the floor is enforced by the server, which is the only
 * place that decides what a pay-what-you-want offer will actually accept.
 */
function inputToCents(value: string): number | undefined {
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  const dollars = Number(trimmed);
  if (!Number.isFinite(dollars) || dollars < 0) return undefined;
  return Math.round(dollars * 100);
}
