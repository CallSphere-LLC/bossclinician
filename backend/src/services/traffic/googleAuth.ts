import { createSign } from "node:crypto";

/**
 * Shared Google credentials for the Website Traffic section.
 *
 * Everything comes from env vars only (pinned in the k8s Secret) — never from
 * the database or the UI, so a shared token can never be pointed at another
 * account. Secrets (private key, refresh token, access tokens) are never logged.
 *
 * - Service account (GA4 Data API, Search Console, Site Verification):
 *   `TRAFFIC_GA_SERVICE_ACCOUNT_JSON` — signed JWT (RS256, node:crypto) exchanged
 *   at https://oauth2.googleapis.com/token, cached per scope set until 60 s
 *   before expiry.
 * - Google Ads: OAuth refresh-token exchange with
 *   `TRAFFIC_GOOGLE_ADS_CLIENT_ID/_CLIENT_SECRET/_REFRESH_TOKEN`.
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const EXPIRY_SKEW_MS = 60_000;

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

function envStr(name: string): string | null {
  const v = process.env[name];
  if (v == null) return null;
  const t = v.trim();
  return t ? t : null;
}

let parsedKeyCache: { raw: string; key: ServiceAccountKey | null } | null = null;

function readServiceAccount(): ServiceAccountKey | null {
  const raw = envStr("TRAFFIC_GA_SERVICE_ACCOUNT_JSON");
  if (!raw) return null;
  if (parsedKeyCache && parsedKeyCache.raw === raw) return parsedKeyCache.key;
  let key: ServiceAccountKey | null = null;
  try {
    const obj = JSON.parse(raw) as Partial<ServiceAccountKey>;
    if (typeof obj.client_email === "string" && typeof obj.private_key === "string" && obj.client_email && obj.private_key) {
      key = {
        client_email: obj.client_email,
        // k8s secrets sometimes carry the key with literal "\n" sequences.
        private_key: obj.private_key.includes("\\n") ? obj.private_key.replace(/\\n/g, "\n") : obj.private_key,
        token_uri: typeof obj.token_uri === "string" ? obj.token_uri : undefined,
      };
    }
  } catch {
    key = null;
  }
  if (!key) console.warn("[traffic] TRAFFIC_GA_SERVICE_ACCOUNT_JSON is set but is not a valid service-account key");
  parsedKeyCache = { raw, key };
  return key;
}

export function serviceAccountConfigured(): boolean {
  return readServiceAccount() !== null;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** Builds the signed RS256 assertion. Exported for unit tests only. */
export function buildServiceAccountJwt(key: ServiceAccountKey, scopes: string[], nowSec: number): string {
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: key.client_email,
    scope: scopes.join(" "),
    aud: TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign(key.private_key);
  return `${unsigned}.${base64url(signature)}`;
}

const saCache = new Map<string, CachedToken>();
const saInflight = new Map<string, Promise<string>>();

async function postToken(body: URLSearchParams, what: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* non-JSON */
  }
  if (!res.ok || typeof json.access_token !== "string") {
    // Only the error code/description — never the request body or any token.
    const err = typeof json.error === "string" ? json.error : `http_${res.status}`;
    const desc = typeof json.error_description === "string" ? `: ${json.error_description}` : "";
    throw new Error(`Google ${what} token exchange failed (${err}${desc})`);
  }
  const expiresIn = typeof json.expires_in === "number" ? json.expires_in : Number(json.expires_in) || 3600;
  return { access_token: json.access_token, expires_in: expiresIn };
}

export async function getServiceAccountToken(scopes: string[]): Promise<string> {
  const key = readServiceAccount();
  if (!key) throw new Error("Google service account not configured (TRAFFIC_GA_SERVICE_ACCOUNT_JSON)");
  const cacheKey = [...new Set(scopes)].sort().join(" ");
  const hit = saCache.get(cacheKey);
  if (hit && hit.expiresAt - EXPIRY_SKEW_MS > Date.now()) return hit.token;
  const pending = saInflight.get(cacheKey);
  if (pending) return pending;
  const p = (async () => {
    const assertion = buildServiceAccountJwt(key, cacheKey.split(" "), Math.floor(Date.now() / 1000));
    const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion });
    const tok = await postToken(body, "service-account");
    saCache.set(cacheKey, { token: tok.access_token, expiresAt: Date.now() + tok.expires_in * 1000 });
    return tok.access_token;
  })();
  saInflight.set(cacheKey, p);
  try {
    return await p;
  } finally {
    saInflight.delete(cacheKey);
  }
}

export function adsConfigured(): boolean {
  return Boolean(
    envStr("TRAFFIC_GOOGLE_ADS_CLIENT_ID") &&
      envStr("TRAFFIC_GOOGLE_ADS_CLIENT_SECRET") &&
      envStr("TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN") &&
      envStr("TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN") &&
      envStr("TRAFFIC_GOOGLE_ADS_CUSTOMER_ID"),
  );
}

let adsCache: CachedToken | null = null;
let adsInflight: Promise<string> | null = null;

export async function getAdsAccessToken(): Promise<string> {
  const clientId = envStr("TRAFFIC_GOOGLE_ADS_CLIENT_ID");
  const clientSecret = envStr("TRAFFIC_GOOGLE_ADS_CLIENT_SECRET");
  const refreshToken = envStr("TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN");
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google Ads OAuth not configured (TRAFFIC_GOOGLE_ADS_CLIENT_ID / _CLIENT_SECRET / _REFRESH_TOKEN)");
  }
  if (adsCache && adsCache.expiresAt - EXPIRY_SKEW_MS > Date.now()) return adsCache.token;
  if (adsInflight) return adsInflight;
  adsInflight = (async () => {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    });
    const tok = await postToken(body, "Ads OAuth");
    adsCache = { token: tok.access_token, expiresAt: Date.now() + tok.expires_in * 1000 };
    return tok.access_token;
  })();
  try {
    return await adsInflight;
  } finally {
    adsInflight = null;
  }
}

function digitsOnly(v: string | null): string | null {
  if (!v) return null;
  const d = v.replace(/[^0-9]/g, "");
  return d || null;
}

export function trafficEnv(): {
  ga4PropertyId: string | null;
  gscSiteUrl: string | null;
  adsCustomerId: string | null;
  adsLoginCustomerId: string | null;
  adsApiVersion: string;
  serviceAccountEmail: string | null;
} {
  const ga = envStr("TRAFFIC_GA4_PROPERTY_ID");
  return {
    ga4PropertyId: digitsOnly(ga ? ga.replace(/^properties\//, "") : null),
    gscSiteUrl: envStr("TRAFFIC_GSC_SITE_URL"),
    adsCustomerId: digitsOnly(envStr("TRAFFIC_GOOGLE_ADS_CUSTOMER_ID")),
    adsLoginCustomerId: digitsOnly(envStr("TRAFFIC_GOOGLE_ADS_LOGIN_CUSTOMER_ID")),
    adsApiVersion: envStr("TRAFFIC_GOOGLE_ADS_API_VERSION") ?? "v25",
    serviceAccountEmail: readServiceAccount()?.client_email ?? null,
  };
}

/** Test hook: forget cached tokens. */
export function __resetGoogleAuthCache(): void {
  saCache.clear();
  saInflight.clear();
  adsCache = null;
  adsInflight = null;
  parsedKeyCache = null;
}
