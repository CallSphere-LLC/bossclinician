import { useCallback, useEffect, useState, type FormEvent } from "react";
import { publicSiteUrl } from "@/lib/siteOrigins";
import {
  LINK_IN_BIO_PREVIEW,
  linkInBioAdminApi,
  type LinkInBioButton,
  type LinkInBioPageSettings,
} from "@/lib/linkInBioApi";
import { AdminApiError } from "@/lib/retreatsApi";
import { Badge, Button, Card, ErrorNotice, Field, Input, PageHeader, Skeleton, Textarea } from "./ui/primitives";

/**
 * Admin > Website > Link in bio (migration 291).
 *
 * The headline and buttons of the new /link-in-bio. Until "Live on my site" is
 * switched on, everything here only shows at /link-in-bio?preview=v2 and the
 * live page keeps its old design; after, every save is live.
 */

export const LINK_IN_BIO_PREVIEW_PATH = `/link-in-bio?preview=${LINK_IN_BIO_PREVIEW}`;

type Draft = Pick<LinkInBioButton, "label" | "description" | "url" | "visible" | "featured">;

const EMPTY_DRAFT: Draft = { label: "", description: "", url: "", visible: true, featured: false };

function messageOf(err: unknown): string {
  if (err instanceof AdminApiError) {
    const fieldErrors = (err.details?.fieldErrors ?? {}) as Record<string, string[] | undefined>;
    const first = Object.values(fieldErrors).flat().find(Boolean);
    return first ?? err.message;
  }
  return "Something went wrong. Please try again in a moment.";
}

function keyFromLabel(label: string, taken: string[]): string {
  const base = label.toLowerCase().replace(/^free:\s*/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "link";
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}-${n}`;
  return key;
}

export default function LinkInBioAdmin() {
  const [page, setPage] = useState<LinkInBioPageSettings | null>(null);
  const [buttons, setButtons] = useState<LinkInBioButton[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [headline, setHeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  const load = useCallback(async () => {
    try {
      const data = await linkInBioAdminApi.get();
      setPage(data.page);
      setHeadline(data.page.headline);
      setButtons(data.buttons);
      setError("");
    } catch (err) {
      setError(messageOf(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
      await load();
      setNotice(done);
      return true;
    } catch (err) {
      setError(messageOf(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function move(index: number, by: -1 | 1) {
    const next = [...buttons];
    const target = index + by;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setButtons(next);
    void run(() => linkInBioAdminApi.reorder(next.map((b) => b.id)), "Order saved.");
  }

  function startEdit(button: LinkInBioButton | null) {
    setEditing(button ? button.id : "new");
    setDraft(button ? { label: button.label, description: button.description, url: button.url, visible: button.visible, featured: button.featured } : EMPTY_DRAFT);
  }

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      () =>
        editing === "new"
          ? linkInBioAdminApi.create({ ...draft, key: keyFromLabel(draft.label, buttons.map((b) => b.key)) })
          : linkInBioAdminApi.update(editing as number, draft),
      editing === "new" ? "Button added." : "Button saved.",
    );
    if (ok) setEditing(null);
  }

  const live = page?.published ?? false;
  const previewUrl = publicSiteUrl(LINK_IN_BIO_PREVIEW_PATH);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Link in bio"
        description="The page your Instagram bio links to. Change the headline and buttons, preview them, then put them live."
        actions={
          <>
            <Button asChild variant="secondary" size="sm">
              <a href={previewUrl} target="_blank" rel="noopener noreferrer">Preview</a>
            </Button>
            <Button
              size="sm"
              variant={live ? "secondary" : "primary"}
              disabled={busy || !page}
              onClick={() => {
                if (!live && !window.confirm("Put the new link-in-bio page live for everyone?")) return;
                void run(() => linkInBioAdminApi.setPublished(!live), live ? "The old page is back on your site." : "The new page is live.");
              }}
            >
              {live ? "Take back to old page" : "Publish"}
            </Button>
          </>
        }
      />

      {error && <ErrorNotice message={error} />}
      {notice && <p className="text-sm text-green-bright" role="status">{notice}</p>}

      {!page ? (
        error ? null : <Skeleton className="h-64" />
      ) : (
        <>
          <Card className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge tone={live ? "green" : "gold"}>{live ? "Live on my site" : "Preview only"}</Badge>
              <span className="text-xs text-ink-soft">
                {live
                  ? "Changes you save here show on bossclinician.com/link-in-bio straight away."
                  : "Your site still shows the old page. Changes here only show in Preview until you publish."}
              </span>
            </div>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => linkInBioAdminApi.saveHeadline(headline), "Headline saved.");
              }}
            >
              <Field label="Headline" hint="under your name">
                <Textarea value={headline} rows={2} maxLength={300} onChange={(e) => setHeadline(e.target.value)} />
              </Field>
              <Button type="submit" size="sm" disabled={busy || headline.trim() === page.headline}>
                Save headline
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="font-display text-lg text-ink">Buttons</h2>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => startEdit(null)}>
                Add a button
              </Button>
            </div>

            {editing === "new" && <ButtonForm draft={draft} setDraft={setDraft} busy={busy} onSubmit={saveDraft} onCancel={() => setEditing(null)} />}

            <ol className="divide-y divide-hairline">
              {buttons.map((button, index) => (
                <li key={button.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex flex-col">
                      <Button size="iconSm" variant="ghost" aria-label={`Move ${button.label} up`} disabled={busy || index === 0} onClick={() => move(index, -1)}>↑</Button>
                      <Button size="iconSm" variant="ghost" aria-label={`Move ${button.label} down`} disabled={busy || index === buttons.length - 1} onClick={() => move(index, 1)}>↓</Button>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={`font-semibold ${button.visible ? "text-ink" : "text-ink-soft line-through"}`}>{button.label}</p>
                      <p className="truncate text-xs text-ink-soft">{button.description}</p>
                      <p className="truncate text-xs text-gold/85">{button.url}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {button.featured && <Badge tone="gold">Featured</Badge>}
                      {!button.visible && <Badge tone="slate">Hidden</Badge>}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void run(() => linkInBioAdminApi.update(button.id, { visible: !button.visible }), button.visible ? "Button hidden." : "Button shown.")}
                      >
                        {button.visible ? "Hide" : "Show"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void run(() => linkInBioAdminApi.update(button.id, { featured: !button.featured }), "Saved.")}
                      >
                        {button.featured ? "Unfeature" : "Feature"}
                      </Button>
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => startEdit(button)}>Edit</Button>
                      <Button
                        size="sm"
                        variant="dangerGhost"
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(`Delete “${button.label}”? Hiding it keeps it for later.`)) void run(() => linkInBioAdminApi.remove(button.id), "Button deleted.");
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                  {editing === button.id && (
                    <div className="mt-3">
                      <ButtonForm draft={draft} setDraft={setDraft} busy={busy} onSubmit={saveDraft} onCancel={() => setEditing(null)} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </Card>
        </>
      )}
    </div>
  );
}

function ButtonForm({
  draft,
  setDraft,
  busy,
  onSubmit,
  onCancel,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  busy: boolean;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
}) {
  return (
    <form onSubmit={onSubmit} className="mb-4 grid gap-3 rounded-lg border border-hairline p-4 sm:grid-cols-2">
      <Field label="Label">
        <Input value={draft.label} maxLength={120} required onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
      </Field>
      <Field label="Link" hint="a page like /lounge, or https://…">
        <Input value={draft.url} maxLength={500} required onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
      </Field>
      <Field label="Description" hint="one short line" className="sm:col-span-2">
        <Input value={draft.description} maxLength={240} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      </Field>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
        <input type="checkbox" className="size-4 rounded border-hairline text-plum" checked={draft.visible} onChange={(e) => setDraft({ ...draft, visible: e.target.checked })} />
        Show on the page
      </label>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
        <input type="checkbox" className="size-4 rounded border-hairline text-plum" checked={draft.featured} onChange={(e) => setDraft({ ...draft, featured: e.target.checked })} />
        Featured (larger, gold frame)
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={busy}>Save button</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
