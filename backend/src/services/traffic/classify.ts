/**
 * Website Traffic — pure classification helpers for first-party tracking.
 *
 * Everything here is deterministic and dependency-free (no `pool`, no `env`,
 * no clock), so it can be unit-tested and imported anywhere without side
 * effects:
 *
 *   - IP parsing, reserved-range detection and truncation (/24 IPv4, /48 IPv6).
 *     A full address is never stored; `truncateIp` is the only form persisted.
 *   - Bot / crawler detection from the user agent.
 *   - A light user-agent parser (device / browser / OS).
 *   - Acquisition channel classification: the brief's eight stored channels
 *     plus a finer `source` key (Google Ads vs organic Google vs ChatGPT …)
 *     computed at read time.
 *   - Path and referrer sanitising, and the never-track path list.
 *
 * Ported from the CallSphere attribution/traffic-log logic and adapted: own
 * hosts come from the caller (derived from env), not from a hard-coded list.
 */

// ─────────────────────────────────────────────────────────────────────────────
// IP addresses
// ─────────────────────────────────────────────────────────────────────────────

export type ParsedIp =
  | { family: 4; octets: [number, number, number, number] }
  | { family: 6; nibbles: string }; // 32 lowercase hex chars, fully expanded

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out.push(n);
  }
  return [out[0], out[1], out[2], out[3]];
}

/**
 * Expand an IPv6 literal to its 32 hex nibbles. Handles `::` compression, a
 * zone index (`%eth0`) and an embedded IPv4 tail (`::ffff:1.2.3.4`). Null on
 * anything it cannot parse with certainty.
 */
function expandIpv6(input: string): string | null {
  let addr = input.trim().toLowerCase();
  const zone = addr.indexOf("%");
  if (zone !== -1) addr = addr.slice(0, zone);
  if (!addr.includes(":")) return null;

  const v4tail = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(addr);
  if (v4tail) {
    const quad = parseIpv4(v4tail[1]);
    if (!quad) return null;
    const hi = ((quad[0] << 8) | quad[1]).toString(16);
    const lo = ((quad[2] << 8) | quad[3]).toString(16);
    addr = `${addr.slice(0, addr.length - v4tail[1].length)}${hi}:${lo}`;
  }

  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 && head.length !== 8) return null;
  const fill = 8 - (head.length + tail.length);
  if (fill < 0 || (halves.length === 2 && fill < 1)) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;

  let nibbles = "";
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nibbles += g.padStart(4, "0");
  }
  return nibbles;
}

/** Parse and normalise; IPv4-mapped IPv6 (`::ffff:a.b.c.d`) collapses to v4. */
export function parseIp(ip: string | null | undefined): ParsedIp | null {
  if (typeof ip !== "string") return null;
  const trimmed = ip.trim();
  if (!trimmed || trimmed.length > 45) return null;
  const v4 = parseIpv4(trimmed);
  if (v4) return { family: 4, octets: v4 };
  const nibbles = expandIpv6(trimmed);
  if (!nibbles) return null;
  if (nibbles.startsWith("00000000000000000000ffff")) {
    const hex = nibbles.slice(24);
    return {
      family: 4,
      octets: [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        parseInt(hex.slice(6, 8), 16),
      ],
    };
  }
  return { family: 6, nibbles };
}

/**
 * Private, loopback, link-local, carrier-NAT, documentation, benchmark and
 * multicast space. These carry no organisation signal and must never be sent
 * to a third-party lookup.
 */
export function isReservedIp(parsed: ParsedIp): boolean {
  if (parsed.family === 4) {
    const [a, b] = parsed.octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51) return true;
    if (a === 203 && b === 0) return true;
    if (a >= 224) return true;
    return false;
  }
  const n = parsed.nibbles;
  if (n === "0".repeat(31) + "1") return true;
  if (/^0{32}$/.test(n)) return true;
  const firstByte = parseInt(n.slice(0, 2), 16);
  if (firstByte === 0xfc || firstByte === 0xfd) return true;
  if (firstByte === 0xfe) {
    const second = parseInt(n.slice(2, 3), 16);
    if (second >= 0x8 && second <= 0xb) return true;
  }
  if (firstByte === 0xff) return true;
  // 2001:db8::/32 documentation range.
  if (n.startsWith("20010db8")) return true;
  return false;
}

/** True for an address worth an organisation lookup (parseable, not reserved). */
export function isPublicIp(ip: string | null | undefined): boolean {
  const parsed = parseIp(ip);
  return parsed !== null && !isReservedIp(parsed);
}

/**
 * The stored form of an address: IPv4 truncated to /24, IPv6 to /48.
 * `203.0.113.77` → `203.0.113.0/24`; `2001:db8:abcd:12::1` → `2001:db8:abcd::/48`.
 * Null for anything unparseable.
 */
export function truncateIp(ip: string | null | undefined): string | null {
  const parsed = parseIp(ip);
  if (!parsed) return null;
  if (parsed.family === 4) {
    const [a, b, c] = parsed.octets;
    return `${a}.${b}.${c}.0/24`;
  }
  const n = parsed.nibbles;
  const groups = [n.slice(0, 4), n.slice(4, 8), n.slice(8, 12)].map((g) => g.replace(/^0+(?=.)/, ""));
  return `${groups.join(":")}::/48`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Bots
// ─────────────────────────────────────────────────────────────────────────────

type BotRule = { re: RegExp; name: string; category: string };

/**
 * Crawlers, AI fetchers, SEO tools, link unfurlers and generic automation.
 * Categories: ai_crawler, ai_assistant, search, seo, social, other.
 */
const BOT_RULES: BotRule[] = [
  { re: /GPTBot/i, name: "GPTBot", category: "ai_crawler" },
  { re: /ClaudeBot|anthropic-ai/i, name: "ClaudeBot", category: "ai_crawler" },
  { re: /CCBot/i, name: "CCBot", category: "ai_crawler" },
  { re: /Google-Extended|Applebot-Extended/i, name: "AI-extended", category: "ai_crawler" },
  { re: /Bytespider/i, name: "Bytespider", category: "ai_crawler" },
  { re: /Meta-ExternalAgent|FacebookBot/i, name: "Meta-ExternalAgent", category: "ai_crawler" },
  { re: /Amazonbot/i, name: "Amazonbot", category: "ai_crawler" },
  { re: /cohere-ai|Diffbot|ImagesiftBot|PetalBot|Timpibot|Omgilibot|YouBot|MistralAI/i, name: "ai-crawler", category: "ai_crawler" },
  { re: /ChatGPT-User|OAI-SearchBot/i, name: "ChatGPT-User", category: "ai_assistant" },
  { re: /Claude-User|Claude-Web/i, name: "Claude-User", category: "ai_assistant" },
  { re: /PerplexityBot|Perplexity-User/i, name: "PerplexityBot", category: "ai_assistant" },
  { re: /DuckAssistBot|Meta-ExternalFetcher/i, name: "assistant-fetch", category: "ai_assistant" },
  { re: /Googlebot|Storebot-Google|Google-InspectionTool|AdsBot-Google|Mediapartners-Google|APIs-Google/i, name: "Googlebot", category: "search" },
  { re: /bingbot|BingPreview|msnbot|adidxbot/i, name: "Bingbot", category: "search" },
  { re: /DuckDuckBot|YandexBot|YandexImages|Baiduspider|Applebot|Sogou|Exabot/i, name: "search-bot", category: "search" },
  { re: /AhrefsBot|SemrushBot|DotBot|MJ12bot|DataForSeoBot|BLEXBot|SeznamBot|serpstatbot|Screaming Frog/i, name: "seo-bot", category: "seo" },
  { re: /facebookexternalhit|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|TelegramBot|Pinterest|redditbot|Embedly|SkypeUriPreview/i, name: "link-preview", category: "social" },
  { re: /HeadlessChrome|PhantomJS|Puppeteer|Playwright|Selenium|Lighthouse|PageSpeed|GTmetrix|Pingdom|UptimeRobot|StatusCake|Site24x7/i, name: "headless", category: "other" },
  { re: /bot\b|bot\/|crawler|spider|crawling|monitor|python-requests|python-urllib|curl\/|wget|Go-http-client|axios\/|node-fetch|okhttp|Java\/|libwww|httpclient|scrapy/i, name: "generic", category: "other" },
];

export type BotClass = { isBot: boolean; botName?: string; botCategory?: string };

export function classifyBot(ua: string | null | undefined): BotClass {
  if (!ua || !ua.trim()) return { isBot: true, botName: "no-user-agent", botCategory: "other" };
  const s = ua.slice(0, 1024);
  for (const rule of BOT_RULES) {
    if (rule.re.test(s)) return { isBot: true, botName: rule.name, botCategory: rule.category };
  }
  return { isBot: false };
}

// ─────────────────────────────────────────────────────────────────────────────
// User agent
// ─────────────────────────────────────────────────────────────────────────────

export type UaInfo = { device: "desktop" | "mobile" | "tablet"; browser: string; os: string };

export function parseUserAgent(ua: string | null | undefined): UaInfo {
  const s = (ua ?? "").slice(0, 1024);
  let os = "Other";
  if (/iPad|iPhone|iPod/.test(s)) os = "iOS";
  else if (/Android/i.test(s)) os = "Android";
  else if (/CrOS/.test(s)) os = "ChromeOS";
  else if (/Windows NT/i.test(s)) os = "Windows";
  else if (/Mac OS X|Macintosh/.test(s)) os = "macOS";
  else if (/Linux/i.test(s)) os = "Linux";

  let browser = "Other";
  if (/Edg(?:e|A|iOS)?\//.test(s)) browser = "Edge";
  else if (/OPR\/|Opera/.test(s)) browser = "Opera";
  else if (/SamsungBrowser/.test(s)) browser = "Samsung Internet";
  else if (/FBAN|FBAV|Instagram|LinkedInApp/.test(s)) browser = "In-app";
  else if (/Firefox\/|FxiOS/.test(s)) browser = "Firefox";
  else if (/Chrome\/|CriOS/.test(s)) browser = "Chrome";
  else if (/Safari\//.test(s)) browser = "Safari";

  let device: UaInfo["device"] = "desktop";
  if (/iPad|Tablet/i.test(s) || (/Android/i.test(s) && !/Mobile/i.test(s))) device = "tablet";
  else if (/Mobi|iPhone|iPod|Android.*Mobile/i.test(s)) device = "mobile";

  return { device, browser, os };
}

// ─────────────────────────────────────────────────────────────────────────────
// Paths and referrers
// ─────────────────────────────────────────────────────────────────────────────

const MAX_PATH = 512;

/**
 * Path only: origin, query string and fragment dropped, slashes collapsed,
 * trailing slash trimmed. Query strings are never stored with a path — the
 * UTM / click-id allow-list is captured into its own columns instead.
 */
export function sanitizePath(raw: unknown): string {
  if (typeof raw !== "string") return "/";
  const withoutOrigin = raw.slice(0, 4096).replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "");
  const cut = withoutOrigin.split("#")[0]?.split("?")[0] ?? "";
  const collapsed = cut.replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  const path = collapsed === "" ? "/" : collapsed.startsWith("/") ? collapsed : `/${collapsed}`;
  return path.slice(0, MAX_PATH);
}

/**
 * Paths that are never recorded: the admin, the member areas, and every URL
 * that carries a personal token or a receipt. Enforced both in the browser
 * tracker and on the server, so a stale client cannot write them.
 */
const NEVER_TRACK: RegExp[] = [
  /^\/admin(?:\/|$)/i,
  /^\/account(?:\/|$)/i,
  /^\/library(?:\/|$)/i,
  /^\/community(?:\/|$)/i,
  /^\/coaching(?:\/|$)/i,
  /^\/contracts(?:\/|$)/i,
  // Member-area index pages; the public /downloads/:slug and /podcasts/:slug
  // pages stay trackable.
  /^\/downloads$/i,
  /^\/my-events(?:\/|$)/i,
  /^\/newsletters$/i,
  /^\/podcasts$/i,
  /^\/work-with-me$/i,
  /^\/host-link(?:\/|$)/i,
  /^\/partners\/dashboard(?:\/|$)/i,
  /^\/retreats\/dashboard(?:\/|$)/i,
  /^\/events\/[^/]+\/room(?:\/|$)/i,
  /^\/login(?:\/|$)/i,
  /^\/logout(?:\/|$)/i,
  /^\/signup(?:\/|$)/i,
  /^\/forgot-password(?:\/|$)/i,
  /^\/reset-password(?:\/|$)/i,
  /^\/verify-email(?:\/|$)/i,
  /^\/verify\//i,
  /^\/book-a-call\/manage(?:\/|$)/i,
  /^\/checkout\/success(?:\/|$)/i,
  /^\/checkout\/paypal(?:\/|$)/i,
  /^\/receipt/i,
  /^\/api(?:\/|$)/i,
];

export function isTrackablePath(path: string): boolean {
  const p = sanitizePath(path);
  return !NEVER_TRACK.some((re) => re.test(p));
}

/** Referrer as origin + path, with no query string (queries can carry tokens). */
export function sanitizeReferrer(raw: unknown): { referrer: string | null; host: string | null } {
  if (typeof raw !== "string" || !raw.trim()) return { referrer: null, host: null };
  try {
    const u = new URL(raw.trim().slice(0, 2048));
    if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "android-app:") {
      return { referrer: null, host: null };
    }
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!host) return { referrer: null, host: null };
    const path = u.pathname && u.pathname !== "/" ? u.pathname.slice(0, 300) : "";
    return { referrer: `${u.protocol}//${host}${path}`, host };
  } catch {
    return { referrer: null, host: null };
  }
}

/** Bounded, trimmed string or null. */
export function clip(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  return v ? v.slice(0, max) : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Click ids
// ─────────────────────────────────────────────────────────────────────────────

const CLICKID_PLACEHOLDER_RE =
  /(^|[_-])(qa|test|testing|sample|dummy|example|placeholder|debug|fake|demo|dev|local|staging|validation|manual|foo|bar|xxx|none|null|na)([_-]|$)/i;
const CLICKID_SCREAMING_SNAKE_RE = /^[A-Z0-9]+(?:_[A-Z0-9]+)+$/;

/**
 * Real ad click-ids are long, opaque, URL-safe, mixed-case tokens. A short or
 * hand-typed value ("test", "QA_LINK_1") must never mark a visit as paid.
 */
export function isPlausibleClickId(id: string | null | undefined): boolean {
  if (!id) return false;
  const v = id.trim();
  if (v.length < 20 || v.length > 512) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(v)) return false;
  if (CLICKID_PLACEHOLDER_RE.test(v)) return false;
  if (CLICKID_SCREAMING_SNAKE_RE.test(v)) return false;
  return true;
}

/** A click-id present but implausible means the whole query string was hand-built. */
export function hasFakeClickId(ids: { gclid?: string | null; gbraid?: string | null; wbraid?: string | null; msclkid?: string | null }): boolean {
  return [ids.gclid, ids.gbraid, ids.wbraid, ids.msclkid].some((id) => !!(id && id.trim()) && !isPlausibleClickId(id));
}

// ─────────────────────────────────────────────────────────────────────────────
// Channel
// ─────────────────────────────────────────────────────────────────────────────

/** The eight stored channels (traffic_sessions.channel). */
export const CHANNELS = [
  "paid_search",
  "organic_search",
  "social",
  "email",
  "referral",
  "direct",
  "ai_assistant",
  "other",
] as const;
export type Channel = (typeof CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  paid_search: "Paid search",
  organic_search: "Organic search",
  social: "Social",
  email: "Email",
  referral: "Referral",
  direct: "Direct",
  ai_assistant: "AI assistants",
  other: "Other / paid social",
};

/** Finer source keys, derived at read time from the stored session fields. */
export const SOURCE_LABELS: Record<string, string> = {
  google_ads: "Google Ads",
  microsoft_ads: "Microsoft Ads",
  meta_ads: "Meta Ads",
  linkedin_ads: "LinkedIn Ads",
  paid_other: "Other paid",
  organic_google: "Organic — Google",
  organic_bing: "Organic — Bing",
  organic_other: "Organic — other search",
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  gemini: "Gemini",
  copilot: "Copilot",
  claude: "Claude",
  ai_other: "Other AI assistant",
  facebook: "Facebook",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  youtube: "YouTube",
  pinterest: "Pinterest",
  tiktok: "TikTok",
  twitter: "X / Twitter",
  reddit: "Reddit",
  social_other: "Other social",
  email: "Email",
  referral: "Referral",
  direct: "Direct",
};

const LLM_HOSTS: Record<string, string> = {
  "chatgpt.com": "chatgpt",
  "chat.openai.com": "chatgpt",
  "openai.com": "chatgpt",
  "perplexity.ai": "perplexity",
  "gemini.google.com": "gemini",
  "bard.google.com": "gemini",
  "copilot.microsoft.com": "copilot",
  "claude.ai": "claude",
  "grok.com": "ai_other",
  "x.ai": "ai_other",
  "you.com": "ai_other",
  "poe.com": "ai_other",
  "phind.com": "ai_other",
  "meta.ai": "ai_other",
  "deepseek.com": "ai_other",
  "chat.deepseek.com": "ai_other",
  "chat.mistral.ai": "ai_other",
};

const LLM_UTM_RE = /chatgpt|openai|perplexity|gemini|claude|copilot|grok|deepseek|llm/;

const APP_PACKAGE_HOSTS: Record<string, string> = {
  "com.google.android.googlequicksearchbox": "google.com",
  "com.google.android.gm": "mail.google.com",
  "com.linkedin.android": "linkedin.com",
  "com.reddit.frontpage": "reddit.com",
  "com.twitter.android": "twitter.com",
  "com.facebook.katana": "facebook.com",
  "com.instagram.android": "instagram.com",
};

const GOOGLE_NON_SEARCH_RE = /^(ads|adwords|business|search|analytics|tagmanager|docs|drive|calendar|accounts|sites|groups|support)\.google\./;
const GOOGLE_SEARCH_RE = /^(www\.)?google\.[a-z.]+$/;
const SEARCH_FAMILY_RE =
  /(^|\.)(bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|search\.brave\.com|ecosia\.org|yandex\.(ru|com)|baidu\.com|startpage\.com|qwant\.com|ask\.com|search\.aol\.com|naver\.com|kagi\.com)$/;
const MAIL_HOST_RE =
  /(^|\.)(mail\.google\.com|outlook\.live\.com|outlook\.office\.com|outlook\.office365\.com|mail\.yahoo\.com|mail\.aol\.com|mail\.proton\.me|icloud\.com)$/;
const SOCIAL_HOSTS: Array<[RegExp, string]> = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, "facebook"],
  [/(^|\.)(instagram\.com)$/, "instagram"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, "linkedin"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)pinterest\.[a-z.]+$|(^|\.)pin\.it$/, "pinterest"],
  [/(^|\.)(tiktok\.com)$/, "tiktok"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, "twitter"],
  [/(^|\.)(reddit\.com)$/, "reddit"],
  [/(^|\.)(threads\.net|snapchat\.com|tumblr\.com|quora\.com|nextdoor\.com|linktr\.ee)$/, "social_other"],
];
const PAID_MEDIUM_RE = /cpc|ppc|paid|sem\b|cpm|display|retarget/;
const EMAIL_MEDIUM_RE = /^e-?mail|newsletter|^email_|mailchimp|klaviyo|kajabi/;

function canonHost(host: string | null | undefined): string {
  const h = (host ?? "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  return APP_PACKAGE_HOSTS[h] ?? h;
}

function socialKey(value: string): string | null {
  if (!value) return null;
  if (/^ig$|instagram/.test(value)) return "instagram";
  if (/^fb$|facebook|messenger|meta\b/.test(value)) return "facebook";
  if (/linkedin/.test(value)) return "linkedin";
  if (/youtube/.test(value)) return "youtube";
  if (/pinterest/.test(value)) return "pinterest";
  if (/tiktok/.test(value)) return "tiktok";
  if (/twitter|^x$/.test(value)) return "twitter";
  if (/reddit/.test(value)) return "reddit";
  return null;
}

export type ChannelInput = {
  referrerHost?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  gclid?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  msclkid?: string | null;
  fbclid?: string | null;
  /** Hosts that are this site (an internal hop is not an acquisition source). */
  ownHosts?: readonly string[];
};

export type ChannelResult = { channel: Channel; source: string; sourceLabel: string };

function result(channel: Channel, source: string): ChannelResult {
  return { channel, source, sourceLabel: SOURCE_LABELS[source] ?? source };
}

function isOwnHost(host: string, ownHosts: readonly string[] | undefined): boolean {
  if (!host) return false;
  return (ownHosts ?? []).some((own) => {
    const o = canonHost(own);
    return o !== "" && (host === o || host.endsWith(`.${o}`));
  });
}

/**
 * Classify one session's first touch. Strongest signal wins:
 *   1. a plausible paid click-id (gclid / gbraid / wbraid / msclkid);
 *   2. an explicit paid UTM medium;
 *   3. an email UTM or webmail referrer;
 *   4. an AI assistant (UTM tag or referrer host);
 *   5. search, social, other referrer host;
 *   6. direct.
 * fbclid is NOT a paid signal: Meta appends it to organic posts and DMs too.
 */
export function classifyChannel(input: ChannelInput): ChannelResult {
  const rawHost = canonHost(input.referrerHost);
  const host = isOwnHost(rawHost, input.ownHosts) ? "" : rawHost;
  const noUtm = hasFakeClickId(input);
  const utmS = noUtm ? "" : (input.utmSource ?? "").trim().toLowerCase();
  const utmM = noUtm ? "" : (input.utmMedium ?? "").trim().toLowerCase();

  // 1. Click-ids.
  if (isPlausibleClickId(input.gclid) || isPlausibleClickId(input.gbraid) || isPlausibleClickId(input.wbraid)) {
    return result("paid_search", "google_ads");
  }
  if (isPlausibleClickId(input.msclkid)) return result("paid_search", "microsoft_ads");

  // 2. Paid UTM.
  if (utmM && PAID_MEDIUM_RE.test(utmM)) {
    if (/google|adwords/.test(utmS)) return result("paid_search", "google_ads");
    if (/bing|microsoft|msn/.test(utmS)) return result("paid_search", "microsoft_ads");
    const social = socialKey(utmS);
    if (social === "facebook" || social === "instagram") return result("other", "meta_ads");
    if (social === "linkedin") return result("other", "linkedin_ads");
    return result("other", "paid_other");
  }

  // 3. Email.
  if ((utmM && EMAIL_MEDIUM_RE.test(utmM)) || /^(e-?mail|newsletter)$/.test(utmS) || (host && MAIL_HOST_RE.test(host))) {
    return result("email", "email");
  }

  // 4. AI assistants.
  const llmFromHost = host ? LLM_HOSTS[host] : undefined;
  if (utmS && LLM_UTM_RE.test(utmS)) {
    const key = /chatgpt|openai/.test(utmS)
      ? "chatgpt"
      : /perplexity/.test(utmS)
        ? "perplexity"
        : /gemini/.test(utmS)
          ? "gemini"
          : /copilot/.test(utmS)
            ? "copilot"
            : /claude/.test(utmS)
              ? "claude"
              : "ai_other";
    return result("ai_assistant", key);
  }
  if (llmFromHost) return result("ai_assistant", llmFromHost);

  // 5. Search / social / referral by host.
  if (host) {
    if (GOOGLE_SEARCH_RE.test(host) && !GOOGLE_NON_SEARCH_RE.test(host)) return result("organic_search", "organic_google");
    if (host === "bing.com" || host.endsWith(".bing.com")) return result("organic_search", "organic_bing");
    if (SEARCH_FAMILY_RE.test(host)) return result("organic_search", "organic_other");
    for (const [re, key] of SOCIAL_HOSTS) if (re.test(host)) return result("social", key);
    return result("referral", "referral");
  }

  // Social without a referrer (in-app browsers strip it): utm or fbclid.
  const social = socialKey(utmS);
  if (social) return result("social", social);
  if (isPlausibleClickId(input.fbclid)) return result("social", "facebook");

  // Search engines named in utm_source without a referrer.
  if (/google/.test(utmS)) return result("organic_search", "organic_google");
  if (/bing/.test(utmS)) return result("organic_search", "organic_bing");

  if (utmS) return result("referral", "referral");
  return result("direct", "direct");
}

// ─────────────────────────────────────────────────────────────────────────────
// Visitor / session keys
// ─────────────────────────────────────────────────────────────────────────────

const KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** A browser-generated visitor or session key, or null if it is not one of ours. */
export function cleanKey(value: unknown): string | null {
  return typeof value === "string" && KEY_PATTERN.test(value) ? value : null;
}
