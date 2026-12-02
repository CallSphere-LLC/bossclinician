import type { PoolClient } from "pg";
import { env, voiceEnabled } from "../../config/env";
import { pool } from "../../db/pool";
import { backendModel } from "../voice/liveConfig";
import { maxDailyBudget } from "./googleAds";
import type { AdsOutcome } from "./googleAdsOutcome";

/**
 * Google Ads AI agent: reads the outcome payload (synced Ads spend × first-party
 * leads and revenue × live account diagnostics) and returns a verdict, findings,
 * recommendations and PROPOSED actions.
 *
 * SAFETY: the agent never touches the ad account. Proposals are validated
 * (action allow-list, campaign id must be a real synced campaign, match-type
 * enum, budget within the ceiling) and stored as `proposed` rows in
 * google_ads_actions; only the approve route applies one, after an owner/admin
 * clicks Approve.
 *
 * Talks to OpenAI's Responses API from Node with the backend's key and base URL,
 * strict JSON schema, `store: false` — the same pattern as courseOutline.ts.
 * Model: GOOGLE_ADS_AI_MODEL when set, otherwise the Node side's text model
 * (`backendModel()`); OPENAI_MODEL is deliberately not read (see config/env.ts).
 */

export const ADS_ACTION_TYPES = ["add_negative_keyword", "pause_campaign", "enable_campaign", "set_campaign_budget"] as const;
export type AdsActionType = (typeof ADS_ACTION_TYPES)[number];
const MATCH_TYPES = ["EXACT", "PHRASE", "BROAD"] as const;
const RISKS = ["low", "medium", "high"] as const;
const VERDICTS = ["scaling", "holding", "wasting", "insufficient_data"] as const;

export interface ProposedAction {
  type: AdsActionType;
  campaignId: string;
  campaignName: string;
  params: Record<string, string | number>;
  rationale: string;
  estimatedImpact: string;
  risk: (typeof RISKS)[number];
}

export interface AdsRecommendation {
  title: string;
  rationale: string;
  impact: "high" | "medium" | "low";
  effort: "low" | "medium" | "high";
  expectedOutcome: string;
  metricToWatch: string;
}

export interface AgentOutput {
  verdict: (typeof VERDICTS)[number];
  summary: string;
  answer: string;
  keyFindings: string[];
  recommendations: AdsRecommendation[];
  proposedActions: ProposedAction[];
}

export const AGENT_TIMEOUT_MS = 90_000;

export const adsAiModel = (): string => process.env.GOOGLE_ADS_AI_MODEL?.trim() || backendModel();

/* ================================ prompt ================================ */

export const ADS_AGENT_INSTRUCTIONS = [
  "You are the Google Ads analyst for Boss Clinician, the business-coaching platform of a licensed clinician. It sells practice-building courses, coaching programs, memberships and events to therapists and other clinicians growing private practices (leaving insurance panels, pricing, marketing, systems, hiring). Customers are clinicians who own or want to start a practice — NOT people looking for therapy for themselves.",
  "",
  "You receive a REAL outcome payload: Google Ads spend synced daily, first-party site data (paid visits identified by channel=paid_search or a captured Google click id, stitched to leads and purchases with revenue), and live account diagnostics. Money fields ending in `Cents` are integer cents — convert to dollars when you write. First-party leads and revenue are the source of truth; Google's own `adsConversions` may be 0 simply because the conversion tag or offline upload is not wired, so never conclude 'ads produced nothing' from that alone.",
  "",
  "Check these first, because each one changes how every other number should be read:",
  "1. live.serving: if status is not ENABLED nothing is running; every rate is historical. Say so first and do not propose bid/budget tuning as if it were live.",
  "2. allConversions vs adsConversions: if Google recorded more than it counts, a conversion action is excluded from the Conversions column and Smart Bidding cannot see it — make that the top recommendation.",
  "3. live.conversionActions: if no ENABLED action is counted, bidding is blind.",
  "Also weigh invalid clicks, phone calls (never conversions unless a call action is wired), landing pages, budget caps and impression share lost to budget (raise budget only after waste is cut) vs lost to rank (a bid/quality problem).",
  "",
  "Search terms carry `junk` flags from simple rules (job seekers, freebie hunters, people seeking therapy, logins, exams, templates, other platforms). Treat them as hints, not verdicts: a flagged term with real conversions is not junk.",
  "",
  "SAMPLE SIZE: small accounts get a handful of clicks per term. Do not draw conclusions from rates on tiny samples; configuration facts are reliable at any volume. Say which findings are statistically thin.",
  "",
  "Be specific and numeric: cite dollars, cost per lead, ROAS, wasted spend, term names, impression share. No generic PPC advice.",
  "",
  "You may PROPOSE actions; a human approves each one before anything changes:",
  "- add_negative_keyword: params.text = the search term, params.matchType = EXACT|PHRASE|BROAD (prefer EXACT or PHRASE for a specific wasting term).",
  "- pause_campaign / enable_campaign: params empty — only with a clear dollar rationale.",
  "- set_campaign_budget: params.dailyBudget = new daily budget in WHOLE dollars.",
  "Every action must use a campaignId and campaignName exactly as they appear in the payload's campaigns list. Propose 0-5 actions, only what the data justifies; with thin data propose fewer or none.",
  "Leave params fields you do not use as empty string / 0. Put a direct answer to the owner's question (if any) in `answer`, otherwise an empty string. Generate 3-6 recommendations.",
].join("\n");

const STR = { type: "string" } as const;

export const ADS_AGENT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "summary", "answer", "keyFindings", "recommendations", "proposedActions"],
  properties: {
    verdict: { type: "string", enum: [...VERDICTS] },
    summary: { type: "string", description: "2-3 sentence outcome verdict citing spend, leads, cost per lead." },
    answer: STR,
    keyFindings: { type: "array", items: STR },
    recommendations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "rationale", "impact", "effort", "expectedOutcome", "metricToWatch"],
        properties: {
          title: STR,
          rationale: STR,
          impact: { type: "string", enum: ["high", "medium", "low"] },
          effort: { type: "string", enum: ["low", "medium", "high"] },
          expectedOutcome: STR,
          metricToWatch: STR,
        },
      },
    },
    proposedActions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "campaignId", "campaignName", "params", "rationale", "estimatedImpact", "risk"],
        properties: {
          type: { type: "string", enum: [...ADS_ACTION_TYPES] },
          campaignId: STR,
          campaignName: STR,
          params: {
            type: "object",
            additionalProperties: false,
            required: ["text", "matchType", "dailyBudget"],
            properties: {
              text: STR,
              matchType: { type: "string", enum: ["EXACT", "PHRASE", "BROAD", ""] },
              dailyBudget: { type: "number" },
            },
          },
          rationale: STR,
          estimatedImpact: STR,
          risk: { type: "string", enum: [...RISKS] },
        },
      },
    },
  },
} as const;

/** Trim the payload to what the model needs (the daily series and hourly split are noise to it). */
export function compactOutcome(o: AdsOutcome): Record<string, unknown> {
  return {
    range: o.range,
    spendCents: o.spendCents,
    clicks: o.clicks,
    impressions: o.impressions,
    ctr: o.ctr,
    avgCpcCents: o.avgCpcCents,
    adsConversions: o.adsConversions,
    allConversions: o.allConversions,
    cpaCents: o.cpaCents,
    impressionShare: o.impressionShare,
    firstParty: o.firstParty,
    costPerLeadCents: o.costPerLeadCents,
    costPerPurchaseCents: o.costPerPurchaseCents,
    roas: o.roas,
    previous: o.previous,
    trackingHealth: o.trackingHealth,
    funnel: o.funnel,
    campaigns: o.campaigns.slice(0, 20),
    keywords: o.keywords.slice(0, 25),
    searchTerms: o.searchTerms.slice(0, 60).map((t) => ({
      term: t.term,
      campaignId: t.campaignId,
      costCents: t.costCents,
      clicks: t.clicks,
      conversions: t.conversions,
      junk: t.junkLabels,
      status: t.status,
    })),
    wastedSpendCents: o.wastedSpendCents,
    junkSpendCents: o.junkSpendCents,
    live: { ...o.live, hourly: undefined },
    cannibalization: { ...o.cannibalization, overlapTerms: o.cannibalization.overlapTerms.slice(0, 8) },
  };
}

/* ============================= validation ============================= */

const clip = (v: unknown, max: number): string => (typeof v === "string" ? v : "").trim().slice(0, max);


/**
 * Validate one proposed action against the real campaigns. Returns null (and a
 * reason) when the proposal must not be stored. Pure.
 */
export function validateProposedAction(
  raw: unknown,
  campaigns: Map<string, string>,
  budgetCeiling: number,
): { ok: true; action: ProposedAction } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "not an object" };
  const a = raw as Record<string, unknown>;
  const type = a.type as AdsActionType;
  if (!ADS_ACTION_TYPES.includes(type)) return { ok: false, reason: "unknown action type" };
  const campaignId = clip(a.campaignId, 32);
  if (!/^\d+$/.test(campaignId)) return { ok: false, reason: "campaignId is not numeric" };
  const name = campaigns.get(campaignId);
  if (name === undefined) return { ok: false, reason: "campaign is not in the synced data" };
  const p = (a.params && typeof a.params === "object" ? a.params : {}) as Record<string, unknown>;
  const risk = RISKS.includes(a.risk as (typeof RISKS)[number]) ? (a.risk as (typeof RISKS)[number]) : "medium";
  let params: Record<string, string | number> = {};
  if (type === "add_negative_keyword") {
    const text = clip(p.text, 80).replace(/\s+/g, " ");
    if (!text) return { ok: false, reason: "negative keyword text is empty" };
    // Google rejects some symbols in keywords; keep a conservative alphabet.
    if (!/^[\p{L}\p{N} '&.+\-/]+$/u.test(text)) return { ok: false, reason: "negative keyword has unsupported characters" };
    const mt = String(p.matchType ?? "").toUpperCase();
    const matchType = (MATCH_TYPES as readonly string[]).includes(mt) ? mt : "PHRASE";
    params = { text, matchType };
  } else if (type === "set_campaign_budget") {
    const amount = Number(p.dailyBudget);
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: "dailyBudget must be positive" };
    if (amount > budgetCeiling) return { ok: false, reason: `dailyBudget exceeds the ${budgetCeiling}/day ceiling` };
    params = { dailyBudget: Math.round(amount * 100) / 100 };
  }
  return {
    ok: true,
    action: {
      type,
      campaignId,
      campaignName: name || clip(a.campaignName, 200),
      params,
      rationale: clip(a.rationale, 1500),
      estimatedImpact: clip(a.estimatedImpact, 300),
      risk,
    },
  };
}

/** Parse + normalise the model's JSON (pure). */
export function normalizeAgentOutput(raw: unknown): Omit<AgentOutput, "proposedActions"> & { proposedActions: unknown[] } {
  const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const verdict = VERDICTS.includes(d.verdict as (typeof VERDICTS)[number]) ? (d.verdict as AgentOutput["verdict"]) : "insufficient_data";
  const recs = (Array.isArray(d.recommendations) ? d.recommendations : []).slice(0, 8).map((r: unknown) => {
    const x = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const lvl = (v: unknown, dflt: "low" | "medium" | "high") => (["low", "medium", "high"].includes(String(v)) ? (String(v) as "low" | "medium" | "high") : dflt);
    return {
      title: clip(x.title, 120),
      rationale: clip(x.rationale, 1500),
      impact: lvl(x.impact, "medium"),
      effort: lvl(x.effort, "medium"),
      expectedOutcome: clip(x.expectedOutcome, 300),
      metricToWatch: clip(x.metricToWatch, 120),
    };
  });
  return {
    verdict,
    summary: clip(d.summary, 2000),
    answer: clip(d.answer, 4000),
    keyFindings: (Array.isArray(d.keyFindings) ? d.keyFindings : []).map((f) => clip(f, 600)).filter(Boolean).slice(0, 12),
    recommendations: recs.filter((r) => r.title),
    proposedActions: Array.isArray(d.proposedActions) ? d.proposedActions.slice(0, 8) : [],
  };
}

function outputTextOf(output: unknown): { text: string; refusal: string | null } {
  let text = "";
  let refusal: string | null = null;
  for (const item of Array.isArray(output) ? output : []) {
    if (!item || typeof item !== "object" || (item as { type?: string }).type !== "message") continue;
    for (const part of (item as { content?: unknown[] }).content ?? []) {
      const p = part as { type?: string; text?: string; refusal?: string };
      if (p?.type === "output_text" && typeof p.text === "string") text += p.text;
      if (p?.type === "refusal") refusal = p.refusal ?? "refused";
    }
  }
  return { text, refusal };
}

/* ================================== run ================================== */

export type AgentRunResult =
  | { ok: true; recommendationId: number }
  | { ok: false; status: number; error: string };

const LOG = "[google-ads-ai]";

export async function runAdsAgent(
  outcome: AdsOutcome,
  opts: { question?: string; createdBy?: string } = {},
): Promise<AgentRunResult> {
  if (!voiceEnabled()) return { ok: false, status: 503, error: "AI isn't set up on this server (OPENAI_API_KEY is missing)." };
  const model = adsAiModel();
  const question = opts.question?.trim().slice(0, 1000) || "";
  const input = question
    ? `The owner asks: "${question}"\n\nAnswer it in "answer" and update recommendations/proposedActions if relevant.\n\nOutcome data (last ${outcome.range.days} days, ${outcome.range.startDate} to ${outcome.range.endDate}):\n${JSON.stringify(compactOutcome(outcome))}`
    : `Analyse this outcome data (last ${outcome.range.days} days, ${outcome.range.startDate} to ${outcome.range.endDate}).\n\n${JSON.stringify(compactOutcome(outcome))}`;

  const started = Date.now();
  let response: Response;
  try {
    response = await fetch(`${env.openai.baseUrl}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.openai.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        instructions: ADS_AGENT_INSTRUCTIONS,
        input,
        text: { format: { type: "json_schema", name: "google_ads_review", strict: true, schema: ADS_AGENT_JSON_SCHEMA } },
        reasoning: { effort: "low" },
        max_output_tokens: 12_000,
        store: false,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(AGENT_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`${LOG} request failed: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, status: 502, error: "We couldn't reach the AI just now (or it took too long). Please try again." };
  }

  const requestId = response.headers.get("x-request-id") ?? "none";
  const body = (await response.json().catch(() => null)) as {
    output?: unknown;
    status?: string;
    error?: { message?: string };
    usage?: { input_tokens?: number; output_tokens?: number };
  } | null;
  if (!response.ok) {
    console.error(`${LOG} refused status=${response.status} request_id=${requestId}: ${body?.error?.message ?? "no detail"}`);
    return { ok: false, status: 502, error: "The AI couldn't review the account just now. Please try again." };
  }
  console.info(
    `${LOG} model=${model} request_id=${requestId} status=${body?.status ?? "?"} in=${body?.usage?.input_tokens ?? "?"} out=${body?.usage?.output_tokens ?? "?"} ms=${Date.now() - started}`,
  );
  if (body?.status === "incomplete") return { ok: false, status: 502, error: "The AI's review was cut short. Please try again." };
  const { text, refusal } = outputTextOf(body?.output);
  if (refusal) return { ok: false, status: 422, error: "The AI declined to answer that. Try rewording the question." };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, status: 502, error: "The AI's answer came back garbled. Please try again." };
  }
  const out = normalizeAgentOutput(raw);

  const campaigns = new Map(outcome.campaigns.map((c) => [c.id, c.name]));
  const ceiling = maxDailyBudget();
  const valid: ProposedAction[] = [];
  for (const p of out.proposedActions) {
    const v = validateProposedAction(p, campaigns, ceiling);
    if (v.ok) valid.push(v.action);
    else console.warn(`${LOG} dropped a proposal: ${v.reason}`);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const rec = await client.query<{ id: string }>(
      `INSERT INTO google_ads_recommendations
         (created_by, range_days, question, verdict, summary, answer, key_findings, recommendations, model)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9) RETURNING id`,
      [
        opts.createdBy ?? null,
        outcome.range.days,
        question || null,
        out.verdict,
        out.summary,
        out.answer || null,
        JSON.stringify(out.keyFindings),
        JSON.stringify(out.recommendations),
        model,
      ],
    );
    const recommendationId = Number(rec.rows[0].id);
    for (const a of valid) await insertProposal(client, a, { recommendationId, source: "agent", createdBy: opts.createdBy ?? null });
    await client.query("COMMIT");
    return { ok: true, recommendationId };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function insertProposal(
  db: Pick<PoolClient, "query">,
  a: ProposedAction,
  meta: { recommendationId: number | null; source: "agent" | "manual"; createdBy: string | null },
): Promise<number> {
  const res = await db.query<{ id: string }>(
    `INSERT INTO google_ads_actions
       (recommendation_id, created_by, source, action_type, campaign_id, campaign_name, params, rationale, estimated_impact, risk)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10) RETURNING id`,
    [
      meta.recommendationId,
      meta.createdBy,
      meta.source,
      a.type,
      a.campaignId,
      a.campaignName,
      JSON.stringify(a.params),
      a.rationale,
      a.estimatedImpact,
      a.risk,
    ],
  );
  return Number(res.rows[0].id);
}

/* ================================= reads ================================= */

export interface StoredAction {
  id: number;
  recommendationId: number | null;
  createdAt: string;
  createdBy: string | null;
  source: string;
  type: AdsActionType;
  campaignId: string;
  campaignName: string;
  params: Record<string, string | number>;
  rationale: string;
  estimatedImpact: string;
  risk: string;
  status: string;
  decidedBy: string | null;
  decidedAt: string | null;
  result: string | null;
}

const ACTION_COLUMNS = `id::int AS id, recommendation_id::int AS "recommendationId", created_at AS "createdAt",
  created_by AS "createdBy", source, action_type AS type, campaign_id AS "campaignId", campaign_name AS "campaignName",
  params, rationale, estimated_impact AS "estimatedImpact", risk, status, decided_by AS "decidedBy",
  decided_at AS "decidedAt", result`;

export async function listActions(opts: { status?: string; limit?: number } = {}): Promise<StoredAction[]> {
  const limit = Math.min(200, Math.max(1, opts.limit ?? 50));
  const res = opts.status
    ? await pool.query(`SELECT ${ACTION_COLUMNS} FROM google_ads_actions WHERE status = $1 ORDER BY created_at DESC LIMIT $2`, [opts.status, limit])
    : await pool.query(`SELECT ${ACTION_COLUMNS} FROM google_ads_actions ORDER BY created_at DESC LIMIT $1`, [limit]);
  return res.rows as StoredAction[];
}

export async function getAction(id: number): Promise<StoredAction | null> {
  const res = await pool.query(`SELECT ${ACTION_COLUMNS} FROM google_ads_actions WHERE id = $1`, [id]);
  return (res.rows[0] as StoredAction | undefined) ?? null;
}

export interface StoredRecommendation {
  id: number;
  createdAt: string;
  createdBy: string | null;
  rangeDays: number;
  question: string | null;
  verdict: string;
  summary: string;
  answer: string | null;
  keyFindings: string[];
  recommendations: AdsRecommendation[];
  model: string;
  actions: StoredAction[];
}

export async function latestRecommendation(id?: number): Promise<StoredRecommendation | null> {
  const res = await pool.query(
    `SELECT id::int AS id, created_at AS "createdAt", created_by AS "createdBy", range_days AS "rangeDays",
            question, verdict, summary, answer, key_findings AS "keyFindings", recommendations, model
       FROM google_ads_recommendations
      ${id ? "WHERE id = $1" : ""}
      ORDER BY created_at DESC LIMIT 1`,
    id ? [id] : [],
  );
  const row = res.rows[0] as Omit<StoredRecommendation, "actions"> | undefined;
  if (!row) return null;
  const actions = await pool.query(
    `SELECT ${ACTION_COLUMNS} FROM google_ads_actions WHERE recommendation_id = $1 ORDER BY id`,
    [row.id],
  );
  return { ...row, actions: actions.rows as StoredAction[] };
}
