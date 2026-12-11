import { loadStripe } from "@stripe/stripe-js/pure";
import type {
  Appearance,
  Stripe,
  StripePaymentElementOptions,
} from "@stripe/stripe-js";
import type { SiteTheme } from "@/lib/siteTheme";

/**
 * Stripe.js, loaded once, and the appearance that makes it look like the rest
 * of the page.
 *
 * The Payment Element is an iframe we cannot style with Tailwind, so the theme
 * has to be restated here in Stripe's own vocabulary. The values are the same
 * tokens the dark theme uses everywhere else — a card field that is nearly the
 * house style reads as a phishing form, so it either matches or it is obviously
 * Stripe's own default.
 */

import { STRIPE_PUBLISHABLE_KEY as PUBLISHABLE_KEY } from "@/lib/paymentMode";
export { stripeTestMode } from "@/lib/paymentMode";

let stripePromise: Promise<Stripe | null> | null = null;

/** False when the key is missing, which the page reports rather than crashing. */
export function stripeConfigured(): boolean {
  return PUBLISHABLE_KEY !== "";
}

/**
 * The shared Stripe.js instance.
 *
 * `loadStripe` is memoised because each call injects the script again, and two
 * copies of Stripe.js on one page break the Payment Element's own state.
 */
export function getStripe(): Promise<Stripe | null> | null {
  if (!stripeConfigured()) return null;
  if (!stripePromise) stripePromise = loadStripe(PUBLISHABLE_KEY);
  return stripePromise;
}

const GOLD = "#C9A46A";
const ORCHID = "#B9A2D6";
const DARK_PLACEHOLDER = "#998BAD";

export const luxeAppearance: Appearance = {
  theme: "night",
  labels: "above",
  variables: {
    fontFamily: "Montserrat, Arial, sans-serif",
    fontSizeBase: "16px",
    spacingUnit: "4px",
    borderRadius: "12px",
    colorPrimary: GOLD,
    // A solid value rather than the page's translucent white: the iframe has no
    // access to what is behind it, so transparency here paints black.
    colorBackground: "#100B1C",
    colorText: "#FFFFFF",
    colorTextSecondary: ORCHID,
    colorTextPlaceholder: DARK_PLACEHOLDER,
    colorDanger: "#F87171",
    iconColor: ORCHID,
    tabIconSelectedColor: "#F0D7A4",
  },
  rules: {
    // A field that is visibly a field: a lifted solid fill and a border that
    // reads against the card, with the digits in white at a medium weight.
    ".Input": {
      backgroundColor: "#1E1630",
      border: "1px solid rgba(255,255,255,0.30)",
      boxShadow: "none",
      padding: "12px 14px",
      color: "#FFFFFF",
      fontWeight: "500",
    },
    ".Input::placeholder": { color: DARK_PLACEHOLDER, fontWeight: "400" },
    ".Input:focus": {
      border: `1px solid rgba(201,164,106,0.6)`,
      boxShadow: "0 0 0 2px rgba(201,164,106,0.35)",
    },
    ".Input--invalid": { border: "1px solid rgba(248,113,113,0.8)" },
    ".Label": {
      fontSize: "11px",
      fontWeight: "600",
      letterSpacing: "0.18em",
      textTransform: "uppercase",
      color: ORCHID,
    },
    ".Tab": {
      backgroundColor: "#1A1329",
      border: "1px solid rgba(255,255,255,0.22)",
    },
    ".Tab:hover": { border: "1px solid rgba(201,164,106,0.35)" },
    ".Tab--selected": {
      backgroundColor: "rgba(201,164,106,0.10)",
      border: `1px solid rgba(201,164,106,0.55)`,
      color: "#FFFFFF",
    },
    ".Block": {
      backgroundColor: "#160F22",
      border: "1px solid rgba(255,255,255,0.18)",
    },
  },
};

/**
 * The same appearance restated for the light site theme. The iframe cannot see
 * the page's CSS variables, so the light palette from site-theme.css is named
 * outright: white fields, ink text, the darker gold the light theme uses.
 * Without it a buyer in light mode types white digits into a near-black box on
 * a white page.
 */
const INK = "#1E1828";
const INK_SOFT = "#564D60";
const HAIRLINE = "#D8D3DF";
const GOLD_ON_LIGHT = "#76501B";
const LIGHT_PLACEHOLDER = "#766F80";

export const luxeLightAppearance: Appearance = {
  theme: "stripe",
  labels: "above",
  variables: {
    fontFamily: "Montserrat, Arial, sans-serif",
    fontSizeBase: "16px",
    spacingUnit: "4px",
    borderRadius: "12px",
    colorPrimary: GOLD_ON_LIGHT,
    colorBackground: "#FFFFFF",
    colorText: INK,
    colorTextSecondary: INK_SOFT,
    colorTextPlaceholder: LIGHT_PLACEHOLDER,
    colorDanger: "#B42318",
    iconColor: INK_SOFT,
    tabIconSelectedColor: GOLD_ON_LIGHT,
  },
  rules: {
    ".Input": {
      backgroundColor: "#FFFFFF",
      border: `1px solid ${HAIRLINE}`,
      boxShadow: "none",
      padding: "12px 14px",
      fontWeight: "500",
    },
    ".Input::placeholder": { color: LIGHT_PLACEHOLDER, fontWeight: "400" },
    ".Input:focus": {
      border: "1px solid rgba(118,80,27,0.7)",
      boxShadow: "0 0 0 2px rgba(201,164,106,0.35)",
    },
    ".Input--invalid": { border: "1px solid rgba(180,35,24,0.7)" },
    ".Label": {
      fontSize: "11px",
      fontWeight: "600",
      letterSpacing: "0.18em",
      textTransform: "uppercase",
      color: INK_SOFT,
    },
    ".Tab": {
      backgroundColor: "#FFFFFF",
      border: `1px solid ${HAIRLINE}`,
      boxShadow: "none",
    },
    ".Tab:hover": { border: "1px solid rgba(118,80,27,0.45)" },
    ".Tab--selected": {
      backgroundColor: "rgba(201,164,106,0.12)",
      border: "1px solid rgba(118,80,27,0.7)",
      color: INK,
    },
    ".Block": {
      backgroundColor: "#F5F1F9",
      border: `1px solid ${HAIRLINE}`,
    },
  },
};

/** The appearance for the active site theme (see `useSiteTheme`). */
export function appearanceForTheme(theme: SiteTheme): Appearance {
  return theme === "light" ? luxeLightAppearance : luxeAppearance;
}

/**
 * The Element's own field set.
 *
 * Name and email are collected by the order form above it. Phone is hidden
 * only when that form collects it too: every hidden field must be supplied
 * at confirmation — asking twice on a phone is
 * how a checkout loses people. The address is the exception: when the offer does
 * not ask for one we let Stripe collect whatever the chosen payment method
 * requires, because some methods will not confirm without it.
 */
export function paymentElementOptions(collectAddress: boolean, collectPhone = false, fixedTermPlan = false): StripePaymentElementOptions {
  return {
    // Fixed-term payment plans show our own authorization box; Stripe's generic "until you cancel" mandate would contradict it.
    ...(fixedTermPlan ? { terms: { card: "never" as const } } : {}),
    layout: { type: "tabs", defaultCollapsed: false },
    fields: {
      billingDetails: {
        name: "never",
        email: "never",
        phone: collectPhone ? "never" : "auto",
        address: collectAddress ? "never" : "auto",
      },
    },
    wallets: { applePay: "auto", googlePay: "auto" },
  };
}
