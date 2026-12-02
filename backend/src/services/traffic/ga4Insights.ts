import { pool } from "../../db/pool";
import { env, voiceEnabled } from "../../config/env";
import { backendModel } from "../voice/liveConfig";
import { outputTextOf } from "../courseOutline";

/**
 * GA4 AI growth analyst (port of CallSphere lib/ga-insights-agent.ts).
 *
 * Reads the synced ga_* tables, compresses the last N days into a small payload
 * and asks OpenAI for structured, data-cited recommendations: site/UX changes,
 * campaign ideas and content ideas. Each run is stored in ga_insights_runs with
 * the exact payload it saw.
 *
 * Uses the backend's direct-OpenAI pattern (services/courseOutline.ts): the
 * Responses API with a strict JSON schema, `store: false`. Model: env
 * `TRAFFIC_AI_MODEL`, else the backend model (`OPENAI_BACKEND_MODEL`).
 */

export const insightsModel = (): string => process.env.TRAFFIC_AI_MODEL?.trim() || backendModel();

const SYSTEM_PROMPT = `You are a senior growth strategist for Boss Clinician — an education and coaching business for therapists and clinicians who run (or want to run) private practices: online courses, a paid membership community, coaching programs, live events and in-person retreats. The website is the main way people discover the brand, join the email list, take quizzes, book calls and buy.

You are given REAL Google Analytics 4 data for a recent period. Produce ACTIONABLE recommendations a very small team (one owner plus a part-time marketer/developer) can ship within 1–2 weeks.

Your insights must be:
- Data-backed: every recommendation cites a specific metric, page, source, channel, country or device from the data
- Specific: "add an email opt-in under the hero on /blog/<slug>" not "improve CTAs"
- Prioritised by expected lift in leads and sales relative to effort
- Concrete: include copy angles, URL paths and metric targets
- Honest: if the data is thin (few sessions), say so in the summary and keep recommendations modest

Do not suggest generic best practices. Do not invent numbers that are not in the data. Never reference individual visitors.

Generate 5–8 recommendations, 3–5 campaign ideas and 3–5 content ideas.`;

/* ------------------------------------------------------------ payload */

export interface InsightsPayload {
  dateRange: { startDate: string; endDate: string };
  overview: {
    totalActiveUsers: number;
    totalNewUsers: number;
    totalSessions: number;
    totalPageViews: number;
    totalEvents: number;
    totalConversions: number;
    avgEngagementRate: number;
    avgBounceRate: number;
    avgSessionDurationSec: number;
    daysCovered: number;
  };
  topPages: Array<{ path: string; title: string; views: number; users: number; engagementRate: number; bounceRate: number; avgEngagementSec: number }>;
  topSources: Array<{ source: string; medium: string; sessions: number; users: number; engagementRate: number; conversions: number }>;
  topChannels: Array<{ channel: string; sessions: number; users: number; engagementRate: number; conversions: number }>;
  topCampaigns: Array<{ campaign: string; source: string; medium: string; sessions: number; conversions: number }>;
  topLandingPages: Array<{ path: string; sessions: number; bounceRate: number; engagementRate: number; conversions: number }>;
  topCountries: Array<{ country: string; users: number; sessions: number }>;
  deviceSplit: Array<{ device: string; users: number; sessions: number; bounceRate: number }>;
  topEvents: Array<{ name: string; count: number; perUser: number }>;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round = (n: number, dp = 4) => Math.round(n * 10 ** dp) / 10 ** dp;

export class NoGaDataError extends Error {
  constructor() {
    super("No Google Analytics data has been synced yet. Run a sync first.");
    this.name = "NoGaDataError";
  }
}

export async function buildInsightsPayload(propertyId: string, days = 28): Promise<InsightsPayload> {
  const bounds = await pool.query<{ start_date: string | null; end_date: string | null; n: string }>(
    `WITH recent AS (
       SELECT date FROM ga_daily_overview WHERE property_id = $1 ORDER BY date DESC LIMIT $2
     )
     SELECT to_char(min(date), 'YYYY-MM-DD') AS start_date, to_char(max(date), 'YYYY-MM-DD') AS end_date, count(*) AS n
       FROM recent`,
    [propertyId, days],
  );
  const b = bounds.rows[0];
  if (!b?.start_date || !b.end_date || num(b.n) === 0) throw new NoGaDataError();
  const p = [propertyId, b.start_date, b.end_date];
  const where = `property_id = $1 AND date BETWEEN $2::date AND $3::date`;

  const [ov, pages, sources, channels, campaigns, landing, countries, devices, events] = await Promise.all([
    pool.query(
      `SELECT sum(active_users) au, sum(new_users) nu, sum(sessions) s, sum(screen_page_views) pv, sum(event_count) ev,
              sum(conversions) conv,
              sum(engagement_rate * sessions) / NULLIF(sum(sessions), 0) er,
              sum(bounce_rate * sessions) / NULLIF(sum(sessions), 0) br,
              sum(average_session_duration * sessions) / NULLIF(sum(sessions), 0) asd,
              count(*) n
         FROM ga_daily_overview WHERE ${where}`,
      p,
    ),
    pool.query(
      `SELECT page_path, max(page_title) title, sum(screen_page_views) views, sum(active_users) users,
              sum(engagement_rate * sessions) / NULLIF(sum(sessions), 0) er,
              sum(bounce_rate * sessions) / NULLIF(sum(sessions), 0) br,
              sum(user_engagement_duration) / NULLIF(sum(active_users), 0) aes
         FROM ga_daily_pages WHERE ${where}
        GROUP BY page_path ORDER BY views DESC LIMIT 15`,
      p,
    ),
    pool.query(
      `SELECT source, medium, sum(sessions) s, sum(active_users) u, sum(conversions) c,
              sum(engagement_rate * sessions) / NULLIF(sum(sessions), 0) er
         FROM ga_daily_sources WHERE ${where}
        GROUP BY source, medium ORDER BY s DESC LIMIT 12`,
      p,
    ),
    pool.query(
      `SELECT channel, sum(sessions) s, sum(active_users) u, sum(conversions) c,
              sum(engagement_rate * sessions) / NULLIF(sum(sessions), 0) er
         FROM ga_daily_channels WHERE ${where}
        GROUP BY channel ORDER BY s DESC`,
      p,
    ),
    pool.query(
      `SELECT campaign, source, medium, sum(sessions) s, sum(conversions) c
         FROM ga_daily_campaigns WHERE ${where} AND campaign NOT IN ('(not set)', '(direct)', '(organic)', '(referral)')
        GROUP BY campaign, source, medium ORDER BY s DESC LIMIT 10`,
      p,
    ),
    pool.query(
      `SELECT landing_page, sum(sessions) s, sum(conversions) c,
              sum(bounce_rate * sessions) / NULLIF(sum(sessions), 0) br,
              sum(engagement_rate * sessions) / NULLIF(sum(sessions), 0) er
         FROM ga_daily_landing_pages WHERE ${where} AND landing_page NOT IN ('(not set)', '(none)', '')
        GROUP BY landing_page ORDER BY s DESC LIMIT 10`,
      p,
    ),
    pool.query(
      `SELECT country, sum(active_users) u, sum(sessions) s
         FROM ga_daily_countries WHERE ${where} GROUP BY country ORDER BY u DESC LIMIT 10`,
      p,
    ),
    pool.query(
      `SELECT device_category, sum(active_users) u, sum(sessions) s,
              sum(bounce_rate * sessions) / NULLIF(sum(sessions), 0) br
         FROM ga_daily_devices WHERE ${where} GROUP BY device_category ORDER BY u DESC`,
      p,
    ),
    pool.query(
      `SELECT event_name, sum(event_count) c, sum(event_count)::float / NULLIF(sum(total_users), 0) pu
         FROM ga_daily_events WHERE ${where} GROUP BY event_name ORDER BY c DESC LIMIT 12`,
      p,
    ),
  ]);

  const o = ov.rows[0] ?? {};
  return {
    dateRange: { startDate: b.start_date, endDate: b.end_date },
    overview: {
      totalActiveUsers: num(o.au),
      totalNewUsers: num(o.nu),
      totalSessions: num(o.s),
      totalPageViews: num(o.pv),
      totalEvents: num(o.ev),
      totalConversions: round(num(o.conv), 2),
      avgEngagementRate: round(num(o.er)),
      avgBounceRate: round(num(o.br)),
      avgSessionDurationSec: round(num(o.asd), 1),
      daysCovered: num(o.n),
    },
    topPages: pages.rows.map((r) => ({
      path: String(r.page_path),
      title: String(r.title ?? ""),
      views: num(r.views),
      users: num(r.users),
      engagementRate: round(num(r.er)),
      bounceRate: round(num(r.br)),
      avgEngagementSec: round(num(r.aes), 1),
    })),
    topSources: sources.rows.map((r) => ({
      source: String(r.source),
      medium: String(r.medium),
      sessions: num(r.s),
      users: num(r.u),
      engagementRate: round(num(r.er)),
      conversions: round(num(r.c), 2),
    })),
    topChannels: channels.rows.map((r) => ({
      channel: String(r.channel),
      sessions: num(r.s),
      users: num(r.u),
      engagementRate: round(num(r.er)),
      conversions: round(num(r.c), 2),
    })),
    topCampaigns: campaigns.rows.map((r) => ({
      campaign: String(r.campaign),
      source: String(r.source),
      medium: String(r.medium),
      sessions: num(r.s),
      conversions: round(num(r.c), 2),
    })),
    topLandingPages: landing.rows.map((r) => ({
      path: String(r.landing_page),
      sessions: num(r.s),
      bounceRate: round(num(r.br)),
      engagementRate: round(num(r.er)),
      conversions: round(num(r.c), 2),
    })),
    topCountries: countries.rows.map((r) => ({ country: String(r.country), users: num(r.u), sessions: num(r.s) })),
    deviceSplit: devices.rows.map((r) => ({
      device: String(r.device_category),
      users: num(r.u),
      sessions: num(r.s),
      bounceRate: round(num(r.br)),
    })),
    topEvents: events.rows.map((r) => ({ name: String(r.event_name), count: num(r.c), perUser: round(num(r.pu), 2) })),
  };
}

/* ------------------------------------------------------- AI response */

export interface Recommendation {
  id: string;
  category: "feature" | "content" | "campaign" | "seo" | "cro";
  title: string;
  rationale: string;
  impact: "high" | "medium" | "low";
  effort: "low" | "medium" | "high";
  expectedLift: string;
  steps: string[];
  metricsToWatch: string[];
}

export interface CampaignIdea {
  id: string;
  title: string;
  channel: string;
  targetAudience: string;
  hook: string;
  landingPage: string;
  budget: "low" | "medium" | "high";
  rationale: string;
}

export interface ContentIdea {
  title: string;
  angle: string;
  targetKeyword: string;
  linkedTo: string;
}

export interface AgentInsights {
  id: number;
  summary: string;
  keyFindings: string[];
  recommendations: Recommendation[];
  campaignIdeas: CampaignIdea[];
  contentIdeas: ContentIdea[];
  generatedAt: string;
  model: string;
  startDate: string;
  endDate: string;
  dataPayload: InsightsPayload;
  tokensUsed: number | null;
}

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const enumOf = (values: string[]) => ({ type: "string", enum: values });
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
});

export const INSIGHTS_JSON_SCHEMA = obj({
  summary: str,
  keyFindings: strArr,
  recommendations: {
    type: "array",
    items: obj({
      id: str,
      category: enumOf(["feature", "content", "campaign", "seo", "cro"]),
      title: str,
      rationale: str,
      impact: enumOf(["high", "medium", "low"]),
      effort: enumOf(["low", "medium", "high"]),
      expectedLift: str,
      steps: strArr,
      metricsToWatch: strArr,
    }),
  },
  campaignIdeas: {
    type: "array",
    items: obj({
      id: str,
      title: str,
      channel: str,
      targetAudience: str,
      hook: str,
      landingPage: str,
      budget: enumOf(["low", "medium", "high"]),
      rationale: str,
    }),
  },
  contentIdeas: {
    type: "array",
    items: obj({ title: str, angle: str, targetKeyword: str, linkedTo: str }),
  },
});

const clip = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const clipArr = (v: unknown, max: number, n: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => clip(x, max)).filter(Boolean).slice(0, n);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

/** Model JSON → the stored shape, trimmed and defaulted. Pure — tested. */
export function normalizeInsights(raw: unknown): Omit<
  AgentInsights,
  "id" | "generatedAt" | "model" | "startDate" | "endDate" | "dataPayload" | "tokensUsed"
> | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const summary = clip(d.summary, 2000);
  if (!summary) return null;
  const objs = (v: unknown) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object") as Record<string, unknown>[];
  return {
    summary,
    keyFindings: clipArr(d.keyFindings, 600, 10),
    recommendations: objs(d.recommendations)
      .map((r, i) => ({
        id: clip(r.id, 80) || `rec-${i + 1}`,
        category: oneOf(r.category, ["feature", "content", "campaign", "seo", "cro"] as const, "cro"),
        title: clip(r.title, 120),
        rationale: clip(r.rationale, 1200),
        impact: oneOf(r.impact, ["high", "medium", "low"] as const, "medium"),
        effort: oneOf(r.effort, ["low", "medium", "high"] as const, "medium"),
        expectedLift: clip(r.expectedLift, 200),
        steps: clipArr(r.steps, 500, 8),
        metricsToWatch: clipArr(r.metricsToWatch, 120, 6),
      }))
      .filter((r) => r.title)
      .slice(0, 10),
    campaignIdeas: objs(d.campaignIdeas)
      .map((c, i) => ({
        id: clip(c.id, 80) || `camp-${i + 1}`,
        title: clip(c.title, 120),
        channel: clip(c.channel, 60),
        targetAudience: clip(c.targetAudience, 500),
        hook: clip(c.hook, 500),
        landingPage: clip(c.landingPage, 300),
        budget: oneOf(c.budget, ["low", "medium", "high"] as const, "low"),
        rationale: clip(c.rationale, 1000),
      }))
      .filter((c) => c.title)
      .slice(0, 6),
    contentIdeas: objs(d.contentIdeas)
      .map((c) => ({
        title: clip(c.title, 200),
        angle: clip(c.angle, 600),
        targetKeyword: clip(c.targetKeyword, 120),
        linkedTo: clip(c.linkedTo, 300),
      }))
      .filter((c) => c.title)
      .slice(0, 6),
  };
}

export class InsightsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "InsightsError";
  }
}

const LOG = "[ga4-insights]";

export async function generateInsights(propertyId: string, triggeredBy = "admin", days = 28): Promise<AgentInsights> {
  if (!voiceEnabled()) throw new InsightsError("AI insights need OPENAI_API_KEY on the server.", 503);
  const payload = await buildInsightsPayload(propertyId, days);
  const model = insightsModel();
  const started = Date.now();

  let response: Response;
  try {
    response = await fetch(`${env.openai.baseUrl}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.openai.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        instructions: SYSTEM_PROMPT,
        input: `GA4 data for ${payload.dateRange.startDate} to ${payload.dateRange.endDate} (${payload.overview.daysCovered} days). Rates are fractions (0.42 = 42%); durations are seconds.\n\n${JSON.stringify(payload)}`,
        text: { format: { type: "json_schema", name: "ga_insights", strict: true, schema: INSIGHTS_JSON_SCHEMA } },
        reasoning: { effort: "low" },
        max_output_tokens: 16_000,
        store: false,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(100_000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    console.error(`${LOG} request failed: ${err instanceof Error ? err.message : String(err)}`);
    throw new InsightsError(
      timedOut
        ? "The AI analysis timed out. This usually works on a second try."
        : "We couldn't reach the AI just now. Please try again in a moment.",
      timedOut ? 504 : 502,
    );
  }

  const requestId = response.headers.get("x-request-id") ?? "none";
  const body = (await response.json().catch(() => null)) as {
    output?: unknown;
    status?: string;
    error?: { message?: string };
    usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
  } | null;
  if (!response.ok) {
    console.error(`${LOG} refused status=${response.status} request_id=${requestId}: ${body?.error?.message ?? "no detail"}`);
    throw new InsightsError(
      response.status === 429
        ? "The AI rate limit was reached. Wait a minute and try again."
        : "The AI couldn't analyse the data just now. Please try again.",
      502,
    );
  }
  console.info(
    `${LOG} model=${model} request_id=${requestId} status=${body?.status ?? "?"} ` +
      `input_tokens=${body?.usage?.input_tokens ?? "?"} output_tokens=${body?.usage?.output_tokens ?? "?"} latency_ms=${Date.now() - started}`,
  );
  if (body?.status === "incomplete") throw new InsightsError("The AI answer was cut short. Please try again.", 502);

  const { text, refusal } = outputTextOf(body?.output);
  if (refusal) throw new InsightsError("The AI declined to analyse this data.", 422);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InsightsError("The AI answer could not be read. Please try again.", 502);
  }
  const insights = normalizeInsights(parsed);
  if (!insights) throw new InsightsError("The AI answer was missing its summary. Please try again.", 502);

  const tokensUsed =
    body?.usage?.total_tokens ?? ((body?.usage?.input_tokens ?? 0) + (body?.usage?.output_tokens ?? 0) || null);
  const saved = await pool.query<{ id: string; generated_at: Date }>(
    `INSERT INTO ga_insights_runs
       (property_id, start_date, end_date, model, summary, key_findings, recommendations, campaign_ideas,
        content_ideas, data_payload, tokens_used, triggered_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12)
     RETURNING id, generated_at`,
    [
      propertyId,
      payload.dateRange.startDate,
      payload.dateRange.endDate,
      model,
      insights.summary,
      JSON.stringify(insights.keyFindings),
      JSON.stringify(insights.recommendations),
      JSON.stringify(insights.campaignIdeas),
      JSON.stringify(insights.contentIdeas),
      JSON.stringify(payload),
      tokensUsed,
      triggeredBy,
    ],
  );
  return {
    ...insights,
    id: Number(saved.rows[0].id),
    generatedAt: new Date(saved.rows[0].generated_at).toISOString(),
    model,
    startDate: payload.dateRange.startDate,
    endDate: payload.dateRange.endDate,
    dataPayload: payload,
    tokensUsed,
  };
}

export async function listInsightsRuns(propertyId: string, limit = 20) {
  const r = await pool.query(
    `SELECT id, generated_at, start_date, end_date, model, summary, tokens_used, triggered_by
       FROM ga_insights_runs WHERE property_id = $1 ORDER BY generated_at DESC LIMIT $2`,
    [propertyId, limit],
  );
  return r.rows.map((row) => ({
    id: Number(row.id),
    generatedAt: new Date(row.generated_at).toISOString(),
    startDate: row.start_date as string,
    endDate: row.end_date as string,
    model: row.model as string,
    summary: row.summary as string,
    tokensUsed: row.tokens_used == null ? null : Number(row.tokens_used),
    triggeredBy: (row.triggered_by as string | null) ?? null,
  }));
}

export async function getInsightsRun(propertyId: string, id: number): Promise<AgentInsights | null> {
  const r = await pool.query(`SELECT * FROM ga_insights_runs WHERE id = $1 AND property_id = $2`, [id, propertyId]);
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    summary: row.summary,
    keyFindings: row.key_findings ?? [],
    recommendations: row.recommendations ?? [],
    campaignIdeas: row.campaign_ideas ?? [],
    contentIdeas: row.content_ideas ?? [],
    generatedAt: new Date(row.generated_at).toISOString(),
    model: row.model,
    startDate: row.start_date,
    endDate: row.end_date,
    dataPayload: row.data_payload,
    tokensUsed: row.tokens_used == null ? null : Number(row.tokens_used),
  };
}
