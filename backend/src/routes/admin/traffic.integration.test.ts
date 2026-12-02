import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import type { Client } from "pg";
import type { AddressInfo } from "net";
import { createTestDatabase, hasTestDatabase } from "../../testing/db";

/**
 * Website Traffic (admin → Website Traffic), end to end against a real schema.
 *
 * Six modules were written against each other's tables: the first-party
 * tracking tables, attribution, the hub overview, Google Ads outcomes and the
 * Search Console panels. Type checks cannot see a wrong column name in raw SQL,
 * so this records a tagged visit, turns it into a lead, and then calls every
 * read endpoint the admin pages call. None may fail, and the lead must come
 * back credited to the paid click that brought it.
 *
 * Google is not configured here, so the Google panels must answer with their
 * "not connected" state rather than an error.
 *
 * Skipped when TEST_DATABASE_URL is unset, like every other suite here.
 */

const describeDb = hasTestDatabase ? describe : describe.skip;

const VISITOR = "zzVisitorKey_0000000000001";
const SESSION = "zzSessionKey_0000000000001";
const GCLID = "Cj0KCQiAx9q6BhCDARIsACwUxu7Hk2pQ4mZ";

describeDb("website traffic (integration)", () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let client: Client;
  let server: ReturnType<express.Express["listen"]>;
  let baseUrl: string;
  let tracking: typeof import("../../services/traffic/tracking");

  beforeAll(async () => {
    db = await createTestDatabase("websitetraffic");
    client = db.client;
    process.env.DATABASE_URL = db.url;
    process.env.JWT_SECRET ??= "integration-test-secret";
    for (const key of Object.keys(process.env)) if (key.startsWith("TRAFFIC_")) delete process.env[key];

    tracking = await import("../../services/traffic/tracking");
    const { adminTrafficRouter } = await import("./traffic");
    const { errorHandler } = await import("../../middleware/errorHandler");

    // Who may call these is settled in routes/admin/index.ts; an owner here.
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as { user: unknown }).user = { sub: "1", email: "owner@example.test", role: "owner" };
      next();
    });
    app.use("/admin/traffic", adminTrafficRouter);
    app.use(errorHandler);
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await new Promise((resolve) => server?.close(resolve));
    const { pool } = await import("../../db/pool");
    await pool.end().catch(() => undefined);
    await db?.drop();
  });

  async function get(path: string): Promise<{ status: number; body: any }> {
    const res = await fetch(`${baseUrl}${path}`);
    const text = await res.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* keep text */
    }
    return { status: res.status, body };
  }

  it("records a tagged visit and credits the lead it produced", async () => {
    const beacon = tracking.parseBeacon({
      t: "pageview",
      v: VISITOR,
      s: SESSION,
      p: "/not-everyones-therapist",
      ti: "Not Everyone's Therapist",
      r: "https://www.google.com/",
      u: { source: "google", medium: "cpc", campaign: "zz-test" },
      c: { gclid: GCLID },
    });
    expect(beacon).not.toBeNull();
    await tracking.ingestBeacon(beacon!, {
      ip: "203.0.113.45",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      hasAdminCookie: false,
      geo: { country: "US", region: null, city: null },
    });

    const session = await client.query(
      `SELECT channel, ip_prefix, gclid FROM traffic_sessions s
         JOIN traffic_visitors v ON v.id = s.visitor_id WHERE v.visitor_key = $1`,
      [VISITOR],
    );
    expect(session.rows).toHaveLength(1);
    expect(session.rows[0].channel).toBe("paid_search");
    expect(session.rows[0].gclid).toBe(GCLID);
    // Stored truncated, never the full address.
    expect(String(session.rows[0].ip_prefix ?? "")).not.toContain("203.0.113.45");

    const contact = await client.query<{ id: number }>(
      `INSERT INTO contacts (email) VALUES ('zz-traffic-lead@example.test') RETURNING id`,
    );
    const lead = await client.query<{ id: number }>(
      `INSERT INTO leads (name, email, source) VALUES ('ZZ Test', 'zz-traffic-lead@example.test', 'contact') RETURNING id`,
    );
    await tracking.recordConversion({
      visitorKey: VISITOR,
      contactId: contact.rows[0].id,
      kind: "lead",
      sourceTable: "leads",
      sourceId: lead.rows[0].id,
    });
    const conversion = await client.query(
      `SELECT kind, gclid, session_id IS NOT NULL AS has_session FROM traffic_conversions`,
    );
    expect(conversion.rows).toEqual([{ kind: "lead", gclid: GCLID, has_session: true }]);
  });

  const reads = [
    "/admin/traffic/overview?days=30",
    "/admin/traffic/status",
    "/admin/traffic/settings",
    "/admin/traffic/visitors/overview?days=30",
    "/admin/traffic/visitors/people?days=30",
    "/admin/traffic/visitors/companies?days=30",
    "/admin/traffic/visitors/sessions?days=30",
    "/admin/traffic/attribution/summary?days=30",
    "/admin/traffic/attribution/breakdown?days=30&dimension=channel&model=first",
    "/admin/traffic/attribution/breakdown?days=30&dimension=landing_page&model=last",
    "/admin/traffic/attribution/quality?days=30",
    "/admin/traffic/attribution/landing-pages?days=30",
    "/admin/traffic/attribution/time-to-convert?days=30",
    "/admin/traffic/attribution/conversions?days=30",
    "/admin/traffic/google-ads?days=30",
    "/admin/traffic/google-ads/status",
    "/admin/traffic/google-ads/sync-runs",
    "/admin/traffic/google-ads/search-terms?days=30",
    "/admin/traffic/google-ads/conversions",
    "/admin/traffic/google-ads/recommendations",
    "/admin/traffic/google-ads/actions",
    "/admin/traffic/analytics/status",
    "/admin/traffic/analytics?days=30",
    "/admin/traffic/analytics/pages?days=30",
    "/admin/traffic/analytics/sync",
    "/admin/traffic/analytics/insights",
    "/admin/traffic/seo/status",
    "/admin/traffic/seo/summary?days=28",
    "/admin/traffic/seo/opportunities?days=28",
    "/admin/traffic/seo/sync-runs",
    "/admin/traffic/seo/coverage",
    "/admin/traffic/seo/sitemaps",
    "/admin/traffic/seo/backlinks",
    "/admin/traffic/seo/citations",
    "/admin/traffic/seo/ai-citations",
  ];

  it("answers every Website Traffic read without a server error", async () => {
    const failures: string[] = [];
    for (const path of reads) {
      const res = await get(path);
      if (res.status >= 500) failures.push(`${path} → ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
    }
    expect(failures).toEqual([]);
  });

  it("shows the tagged lead on the attribution pages and the visitor journey", async () => {
    const summary = await get("/admin/traffic/attribution/summary?days=30");
    expect(summary.status).toBe(200);
    expect(JSON.stringify(summary.body)).toMatch(/lead/i);

    const conversions = await get("/admin/traffic/attribution/conversions?days=30");
    expect(conversions.status).toBe(200);
    expect(JSON.stringify(conversions.body)).toContain("zz-traffic-lead@example.test");

    const visitor = await client.query<{ id: number }>(`SELECT id FROM traffic_visitors WHERE visitor_key = $1`, [VISITOR]);
    const journey = await get(`/admin/traffic/visitors/${visitor.rows[0].id}`);
    expect(journey.status).toBe(200);
    expect(JSON.stringify(journey.body)).toContain("/not-everyones-therapist");
  });
});
