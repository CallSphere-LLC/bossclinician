import express, { Request, Response, Router } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { ADMIN_ACCESS_COOKIE, ADMIN_REFRESH_COOKIE } from "../../auth/adminSession";
import { cleanKey, clip } from "../../services/traffic/classify";
import { ingestBeacon, parseBeacon } from "../../services/traffic/tracking";

/**
 * POST /api/traffic/beacon — the first-party analytics beacon.
 *
 * Sent by frontend/src/lib/trafficTracker.ts, which only loads after the
 * visitor allowed analytics. `navigator.sendBeacon` posts its body as
 * `text/plain`, which the app-wide JSON parser ignores, so this route carries
 * its own small text parser and accepts either a string or an object body.
 *
 * Always 204 — accepted, refused, malformed or rate-limited alike — so a
 * client learns nothing it could tune against and the page never sees an
 * error. The work happens after the response has been sent.
 */
export const trafficBeaconRouter = Router();

/**
 * Keyed on address + visitor key, never address alone: if the proxy ever hands
 * every visitor the same address, an address-only limit would throttle the
 * whole site. Generous because one page view can send three beacons.
 */
const beaconLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: false,
  legacyHeaders: false,
  keyGenerator: (req: Request): string => `${ipKeyGenerator(req.ip ?? "")}:${visitorFrom(req) ?? "anon"}`,
  handler: (_req: Request, res: Response) => {
    res.status(204).end();
  },
});

function bodyObject(req: Request): unknown {
  const body: unknown = req.body;
  if (typeof body === "string") {
    if (body.length > 8192) return null;
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body;
}

function visitorFrom(req: Request): string | null {
  const body = bodyObject(req);
  if (body && typeof body === "object" && !Array.isArray(body)) return cleanKey((body as Record<string, unknown>).v);
  return null;
}

function header(req: Request, name: string): string | null {
  const raw = req.headers[name];
  return clip(Array.isArray(raw) ? raw[0] : raw, 80);
}

trafficBeaconRouter.post(
  "/traffic/beacon",
  express.text({ type: () => true, limit: "8kb" }),
  beaconLimiter,
  (req: Request, res: Response) => {
    res.status(204).end();

    const input = parseBeacon(bodyObject(req));
    if (!input) return;

    // The raw address stays in this closure for the org lookup and is never stored.
    const ip = req.ip ?? "";
    const country = header(req, "cf-ipcountry");
    void ingestBeacon(input, {
      ip,
      userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : "",
      hasAdminCookie: Boolean(req.cookies?.[ADMIN_ACCESS_COOKIE] || req.cookies?.[ADMIN_REFRESH_COOKIE]),
      geo: {
        country: country && /^[A-Za-z]{2}$/.test(country) && country.toUpperCase() !== "XX" ? country.toUpperCase() : null,
        region: header(req, "cf-region"),
        city: header(req, "cf-ipcity"),
      },
    });
  },
);
