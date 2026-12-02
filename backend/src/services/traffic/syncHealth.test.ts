import { describe, expect, it } from "vitest";
import { classifyGoogleError, deriveHealth, friendlyGoogleError, jobService } from "./syncHealth";

const at = new Date("2026-12-01T10:00:00Z");
const email = "svc@example.iam.gserviceaccount.com";

describe("google error mapping", () => {
  it("maps permission and not-verified errors to access", () => {
    expect(classifyGoogleError("Search Console 403: User does not have sufficient permission for site 'sc-domain:example.com'")).toBe("access");
    expect(classifyGoogleError("daily: Search Console 404: site not found sc-domain:example.com")).toBe("access");
    expect(classifyGoogleError("PERMISSION_DENIED: caller lacks access")).toBe("access");
    expect(friendlyGoogleError("GA4 403 forbidden")).toBe("Google hasn't granted access yet.");
  });

  it("maps other failures and empty input", () => {
    expect(classifyGoogleError("invalid_grant")).toBe("auth");
    expect(classifyGoogleError("429 RESOURCE_EXHAUSTED")).toBe("quota");
    expect(classifyGoogleError("Timed out")).toBe("timeout");
    expect(classifyGoogleError("boom")).toBe("other");
    expect(friendlyGoogleError(null)).toBeNull();
  });

  it("knows which service a job needs", () => {
    expect(jobService("googleAds.agent")).toBe("ads");
    expect(jobService("seo.gscSync")).toBe("gsc");
    expect(jobService("traffic.ga4Sync")).toBe("ga4");
    expect(jobService("traffic.retention")).toBeNull();
    expect(jobService("seo.aiCitations")).toBeNull();
  });
});

describe("deriveHealth", () => {
  it("is not connected when settings are missing", () => {
    const h = deriveHealth("ads", false, ["X"], null, null, null, null);
    expect(h.state).toBe("not_connected");
    expect(h.message).toContain("no Google Ads account linked");
  });

  it("waits until the first import finishes", () => {
    expect(deriveHealth("ga4", true, [], null, null, null, email).state).toBe("waiting");
  });

  it("needs access after a refused import, naming the service account", () => {
    const h = deriveHealth(
      "gsc",
      true,
      [],
      null,
      { status: "failed", at, error: "Search Console 403: User does not have sufficient permission" },
      null,
      email,
    );
    expect(h.state).toBe("needs_access");
    expect(h.label).toBe("Needs access");
    expect(h.action).toBe(`Add ${email} as a Full user in Search Console (Settings → Users and permissions).`);
    expect(h.technical).toContain("403");
  });

  it("is failing on other errors and connected only after success", () => {
    expect(deriveHealth("ga4", true, [], null, { status: "failed", at, error: "boom" }, null, email).state).toBe("failing");
    const ok = deriveHealth("ga4", true, [], null, { status: "success", at, error: null }, at, email);
    expect(ok.state).toBe("connected");
    expect(ok.lastSuccessAt).toBe(at.toISOString());
  });
});
