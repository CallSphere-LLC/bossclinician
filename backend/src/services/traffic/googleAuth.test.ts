import { afterEach, describe, expect, it } from "vitest";
import { createVerify, generateKeyPairSync } from "node:crypto";
import {
  __resetGoogleAuthCache,
  adsConfigured,
  buildServiceAccountJwt,
  serviceAccountConfigured,
  trafficEnv,
} from "./googleAuth";

const ENV_KEYS = [
  "TRAFFIC_GA_SERVICE_ACCOUNT_JSON",
  "TRAFFIC_GA4_PROPERTY_ID",
  "TRAFFIC_GOOGLE_ADS_CLIENT_ID",
  "TRAFFIC_GOOGLE_ADS_CLIENT_SECRET",
  "TRAFFIC_GOOGLE_ADS_REFRESH_TOKEN",
  "TRAFFIC_GOOGLE_ADS_DEVELOPER_TOKEN",
  "TRAFFIC_GOOGLE_ADS_CUSTOMER_ID",
];

afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  __resetGoogleAuthCache();
});

describe("googleAuth", () => {
  it("signs a verifiable RS256 assertion", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const key = { client_email: "svc@example.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };
    const jwt = buildServiceAccountJwt(key, ["scope-a", "scope-b"], 1_700_000_000);
    const [h, c, sig] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(claims).toMatchObject({ iss: key.client_email, scope: "scope-a scope-b", exp: 1_700_003_600 });
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
  });

  it("reports not configured for missing or invalid JSON", () => {
    expect(serviceAccountConfigured()).toBe(false);
    process.env.TRAFFIC_GA_SERVICE_ACCOUNT_JSON = "{not json";
    expect(serviceAccountConfigured()).toBe(false);
    process.env.TRAFFIC_GA_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "a@b.c", private_key: "k" });
    expect(serviceAccountConfigured()).toBe(true);
    expect(trafficEnv().serviceAccountEmail).toBe("a@b.c");
  });

  it("normalises ids from env", () => {
    process.env.TRAFFIC_GA4_PROPERTY_ID = "properties/123456";
    process.env.TRAFFIC_GOOGLE_ADS_CUSTOMER_ID = "123-456-7890";
    const env = trafficEnv();
    expect(env.ga4PropertyId).toBe("123456");
    expect(env.adsCustomerId).toBe("1234567890");
    expect(env.adsApiVersion).toBe("v25");
  });

  it("needs every Ads credential", () => {
    process.env.TRAFFIC_GOOGLE_ADS_CLIENT_ID = "id";
    expect(adsConfigured()).toBe(false);
  });
});
