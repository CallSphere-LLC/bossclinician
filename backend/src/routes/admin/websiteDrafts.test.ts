import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import { errorHandler } from "../../middleware/errorHandler";
import { websiteDraftsRouter } from "./websiteDrafts";
import { pagesRouter } from "../public/pages";

const { query, loadPublishedOffer, buildOfferView } = vi.hoisted(() => ({
  query: vi.fn(), loadPublishedOffer: vi.fn(), buildOfferView: vi.fn(),
}));
vi.mock("../../db/pool", () => ({ pool: { query } }));
vi.mock("../public/offers", () => ({ loadPublishedOffer, buildOfferView }));

describe("website draft routes", () => {
  let server: ReturnType<express.Express["listen"]>;
  let origin: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const role = req.get("x-test-role");
      if (role) req.user = { sub: 1, email: "studio@example.test", role };
      next();
    });
    app.use("/api", pagesRouter);
    app.use("/admin/website-drafts", websiteDraftsRouter);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
  beforeEach(() => { query.mockReset(); loadPublishedOffer.mockReset(); buildOfferView.mockReset(); });

  function save(revision: number, path = "/club/sales") {
    return fetch(origin + "/admin/website-drafts" + path, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revision, title: "Draft headline", sections: [] }),
    });
  }

  it("saves into isolated draft storage and responds without caching", async () => {
    query.mockResolvedValueOnce({ rows: [{ revision: 1, updatedAt: "2026-12-08T12:00:00.000Z" }] });
    const response = await save(0);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ title: "Draft headline", revision: 1 });
    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/INSERT INTO website_drafts/),
      ["club/sales", JSON.stringify({ title: "Draft headline", sections: [] })],
    );
    expect((await fetch(origin + "/pages/club/sales")).status).toBe(404);
  });

  it("saves recognized colors and rejects invalid color CSS before writing", async () => {
    const putColors = (text: string) => fetch(origin + "/admin/website-drafts/club/sales", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ revision: 0, title: "Palette", sections: [], colors: { text } }),
    });
    expect((await putColors("url(https://example.test)")).status).toBe(400);
    expect(query).not.toHaveBeenCalled();

    query.mockResolvedValueOnce({ rows: [{ revision: 1 }] });
    const response = await putColors("#29314A");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ colors: { text: "#29314A" } });
  });

  it("rejects stale writes without replacing another editor's draft", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    expect((await save(1)).status).toBe(409);
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/WHERE draft_key = \$1 AND revision = \$3/), [
      "club/sales", JSON.stringify({ title: "Draft headline", sections: [] }), 1,
    ]);
  });

  it("keeps checkout separate and refuses unknown page types", async () => {
    query.mockResolvedValueOnce({ rows: [] });
    const response = await fetch(origin + "/admin/website-drafts/club/checkout");
    expect(await response.json()).toBeNull();
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/FROM website_drafts/), ["club/checkout"]);

    query.mockClear();
    expect((await save(0, "/club/publish")).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });
  function publication(role: string, action: "publish" | "withdraw", publishedRevision: number | null, page = "custom:demo") {
    return fetch(origin + "/admin/website-drafts/" + page + "/sales/publication", {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-role": role },
      body: JSON.stringify({ revision: 2, publishedRevision, action }),
    });
  }

  it("requires publishing permission and rejects a stale publication", async () => {
    expect((await publication("marketing", "publish", null)).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValueOnce({ rows: [] });
    expect((await publication("admin", "publish", 1)).status).toBe(409);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("published_revision IS NOT DISTINCT FROM"), ["custom:demo/sales", 2, 1, true]);
  });

  it("keeps mismatched Club price cards private and publishes a matching draft", async () => {
    const document = { placement: "replace", sections: [{ kind: "html", body:
      '<article class="bc-pricecard"><div>$997</div></article><article class="bc-pricecard"><p>$366 per month ($1,098 total)</p></article>',
    }] };
    query.mockResolvedValueOnce({ rows: [{ document }] });
    loadPublishedOffer.mockResolvedValue({ id: 39 });
    buildOfferView.mockResolvedValueOnce({ pricingOptions: [
      { amountCents: 199700, billing: {} },
      { amountCents: 39700, billing: { planTotalCents: 238200 } },
    ] });
    expect((await publication("admin", "publish", null, "club")).status).toBe(409);
    expect(query).toHaveBeenCalledTimes(1);

    query.mockResolvedValueOnce({ rows: [{ document }] });
    query.mockResolvedValueOnce({ rows: [{ document, revision: 2, publishedRevision: 2 }] });
    buildOfferView.mockResolvedValueOnce({ pricingOptions: [
      { amountCents: 99700, billing: {} },
      { amountCents: 36600, billing: { planTotalCents: 109800 } },
    ] });
    expect((await publication("admin", "publish", null, "club")).status).toBe(200);
  });

  it("separates the public snapshot from later working drafts", async () => {
    const draftDocument = { title: "Private draft", sections: [] };
    const publicDocument = { title: "Approved version", sections: [] };
    query.mockResolvedValueOnce({ rows: [{ document: draftDocument, revision: 2, publishedRevision: null }] });
    const withdrawal = await publication("admin", "withdraw", 1);
    expect(await withdrawal.json()).toMatchObject({ ...draftDocument, publishedRevision: null });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("ELSE NULL END"), ["custom:demo/sales", 2, 1, false]);

    query.mockResolvedValueOnce({ rows: [{ published_document: publicDocument }] });
    const publicResponse = await fetch(origin + "/api/website-publications/custom:demo");
    expect(await publicResponse.json()).toEqual(publicDocument);
    expect(query).toHaveBeenLastCalledWith(expect.stringMatching(/^SELECT published_document /), ["custom:demo/sales"]);
  });

});
