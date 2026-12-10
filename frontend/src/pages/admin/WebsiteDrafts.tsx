import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Eye, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { adminApi } from "@/lib/api";
import { publicSiteUrl } from "@/lib/siteOrigins";
import { WebsiteSections, type DraftSection, type WebsiteDraft } from "@/components/website/WebsiteSections";
import { useAuth } from "@/hooks/useAuth";
import { isStandaloneWebsitePage, websitePages, websitePath } from "@/components/website/websitePages";
import { Button, Card, ErrorNotice, Field, Input, PageHeader, Skeleton, Textarea } from "./ui/primitives";
import { PublicationHistory } from "./ui/PublicationHistory";
import { useConfirm } from "./ui/Dialog";
import { BuilderSelect } from "./ui/BuilderSelect";
import { WebsiteColorFields } from "./ui/WebsiteColorFields";
import { websiteColorPattern, type WebsiteColors } from "@/components/website/websiteColors";
import "./websiteDrafts.css";

const surfaces = { sales: "Sales page", checkout: "Checkout", confirmation: "Confirmation", email: "Email" };
const kinds = {
  text: "Text",
  html: "HTML code",
  image: "Image",
  gallery: "Photo gallery",
  video: "Video",
  offer: "Offer and pricing",
  roadmap: "Roadmap",
  resources: "Resources",
  faq: "FAQ",
  button: "Button",
  calculator: "Club curriculum calculator",
};
const options = (values: Readonly<Record<string, string>>) =>
  Object.entries(values).map(([value, label]) => ({ value, label }));

type Surface = keyof typeof surfaces;
type SectionKind = keyof typeof kinds;

const widths = { Phone: 390, Tablet: 768, Desktop: 1280 };

export default function WebsiteDrafts() {
  const [page, setPage] = useState("club");
  const [customPages, setCustomPages] = useState<Record<string, string>>({});
  const [newSlug, setNewSlug] = useState("");
  const [surface, setSurface] = useState<Surface>("sales");
  const [draft, setDraft] = useState<WebsiteDraft | null>(null);
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [kind, setKind] = useState<SectionKind>("text");
  const [device, setDevice] = useState<keyof typeof widths>("Desktop");
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [confirm, confirmDialog] = useConfirm();
  const { user } = useAuth();
  const canPublish = (user?.role === "owner" || user?.role === "admin") && surface === "sales";
  const published = draft?.publishedRevision != null;
  const htmlPlacement = surface === "sales" && !isStandaloneWebsitePage(page)
    && draft?.sections.length === 1 && draft.sections[0].kind === "html"
    ? draft.placement ?? "after"
    : null;
  const dirty = draft !== null && JSON.stringify(draft) !== saved;
  const invalidColors = draft != null && [draft.colors, ...draft.sections.map((section) => section.colors)]
    .some((colors) => Object.values(colors ?? {}).some((color) => !websiteColorPattern.test(color)));

  useEffect(() => {
    let active = true;
    adminApi.websiteDraftPages().then((result) => {
      if (!active) return;
      setCustomPages((current) => ({ ...Object.fromEntries(result.map((entry) => [entry.page, entry.title])), ...current }));
    }).catch(() => { if (active) setError("We couldn't load your custom pages."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    adminApi.websiteDraftGet(page, surface).then((result) => {
      if (!active) return;
      const next = result ?? { title: websitePages[page] ?? page.slice("custom:".length).replace(/-/g, " "), revision: 0, sections: [] };
      setDraft(next);
      setSaved(JSON.stringify(next));
    }).catch(() => {
      if (!active) return;
      setDraft(null);
      setError("We couldn't load this draft.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, surface, attempt]);

  async function open(nextPage: string, nextSurface: Surface) {
    const targetSurface = nextPage.startsWith("custom:") ? "sales" : nextSurface;
    if (nextPage === page && targetSurface === surface) return true;
    if (loading || saving) return false;
    if (dirty && !await confirm({ title: "Leave this draft?", description: "Unsaved edits will be discarded." })) return;
    setDraft(null);
    setLoading(true);
    setPage(nextPage);
    setSurface(targetSurface);
    return true;
  }

  async function addPage() {
    const slug = newSlug.trim().toLowerCase();
    if (slug.length > 60 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setError("Use up to 60 letters or numbers separated by hyphens for the page URL.");
      return;
    }
    const key = "custom:" + slug;
    if (key !== page && !await open(key, "sales")) return;
    setCustomPages((current) => ({ ...current, [key]: current[key] ?? slug }));
    setNewSlug("");
  }

  async function save() {
    if (!draft || saving || invalidColors) return;
    setSaving(true);
    setError("");
    try {
      const result = await adminApi.websiteDraftSave(page, surface, draft);
      setDraft(result);
      setSaved(JSON.stringify(result));
      if (page.startsWith("custom:")) setCustomPages((current) => ({ ...current, [page]: result.title }));
      toast.success("Draft saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't save this draft.");
    } finally {
      setSaving(false);
    }
  }

  async function changePublication(action: "publish" | "withdraw") {
    if (!draft || dirty || saving || !canPublish) return;
    const publish = action === "publish";
    if (!await confirm({
      title: publish ? "Publish these website sections?" : "Take these sections off the website?",
      description: publish
        ? draft.placement === "replace"
          ? "The saved layout will replace the existing page body and its buttons. Check the published page after continuing."
          : "Visitors will see the saved sections " + (draft.placement === "before" ? "above" : "below") + " the existing page at " + websitePath(page) + "."
        : "The saved draft will stay in the Studio for editing.",
      confirmLabel: publish ? "Publish sections" : "Take offline",
      destructive: !publish,
    })) return;

    setSaving(true);
    setError("");
    try {
      const result = await adminApi.websiteDraftPublication(page, draft, action);
      setDraft(result);
      setSaved(JSON.stringify(result));
      toast.success(publish ? "Sections published" : "Sections taken offline");
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't update the publication.");
    } finally {
      setSaving(false);
    }
  }

  function updateSection(id: string, field: keyof Omit<DraftSection, "id" | "kind" | "colors">, value: string) {
    setDraft((previous) => previous && ({
      ...previous,
      sections: previous.sections.map((section) => section.id === id ? { ...section, [field]: value } : section),
    }));
  }

  function updateSectionColors(id: string, colors: WebsiteColors | undefined) {
    setDraft((previous) => previous && ({
      ...previous,
      sections: previous.sections.map((section) => section.id === id ? { ...section, colors } : section),
    }));
  }

  function move(index: number, step: number) {
    if (!draft) return;
    const sections = [...draft.sections];
    const [section] = sections.splice(index, 1);
    sections.splice(index + step, 0, section);
    setDraft({ ...draft, sections });
  }

  async function startHtmlPage() {
    if (!draft || saving || surface !== "sales") return;
    if (draft.sections.length && !await confirm({
      title: "Start a full HTML page?",
      description: "This replaces the sections in your editor with one HTML field. Your saved draft changes only when you choose Save draft.",
      confirmLabel: "Replace editor sections",
      destructive: true,
    })) return;
    setDraft({ ...draft, placement: "replace", sections: [{
      id: crypto.randomUUID(), kind: "html", heading: "", body: "", media: "", alt: "", label: "", destination: "",
    }] });
    setView("edit");
  }

  function addSection() {
    setDraft((current) => current && ({
      ...current,
      sections: [...current.sections, {
        id: crypto.randomUUID(), kind, heading: "", body: "", media: "", alt: "", label: "", destination: "",
      }],
    }));
    setView("edit");
  }

  return (
    <div className="website-builder space-y-6">
      <PageHeader eyebrow="Website" title="Website builder"
        description="Edit your private draft, preview it, then save your changes. Use a full HTML page or compose individual sections."
        actions={<>
          <Button type="button" variant="secondary" disabled={loading || !draft}
            onClick={() => setView(view === "edit" ? "preview" : "edit")}>
            {view === "edit" ? <Eye /> : <Pencil />}
            {view === "edit" ? "Live preview" : "Continue editing"}
          </Button>
          <Button type="button" disabled={!dirty || loading || saving || invalidColors} onClick={save}>
            <Save />{saving ? "Saving…" : "Save draft"}
          </Button>
        </>}
      />
      {error && <ErrorNotice message={error} />}
      <Card className="p-4 sm:p-6">
        <div className="website-builder-toolbar">
          <BuilderSelect label="Website page" disabled={loading || saving} value={page}
            onChange={(value) => void open(value, surface)}
            groups={[
              { label: "Existing pages", choices: options(websitePages) },
              ...(Object.keys(customPages).length ? [{ label: "Custom pages", choices: options(customPages) }] : []),
            ]} />
          <BuilderSelect label="Preview type" disabled={loading || saving || page.startsWith("custom:")}
            value={surface} onChange={(value) => void open(page, value as Surface)} choices={options(surfaces)} />

        </div>
        <form className="website-builder-new-page mt-5 border-t border-hairline pt-5"
          onSubmit={(e) => { e.preventDefault(); void addPage(); }}>
          <Field label="New page URL" hint="Published pages live under /pages/.">
            <Input value={newSlug} maxLength={60} placeholder="private-practice-roadmap"
              onChange={(e) => setNewSlug(e.target.value)} />
          </Field>
          <Button type="submit" variant="secondary" disabled={!newSlug.trim() || loading || saving}><Plus />Create page</Button>
        </form>
      </Card>
      {dirty && <p role="status" className="text-sm text-ink-soft">Unsaved changes</p>}
      {invalidColors && <ErrorNotice message="Correct the highlighted HEX colors before saving." />}
      {surface === "sales" && !loading && draft && (
        <Card className="website-builder-status flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5"
          data-published={published}>
          <div>
            <p className="font-semibold text-ink">{published ? "Published sections" : "Private draft"}</p>
            <p className="text-xs text-ink-soft">{websitePath(page)}</p>
            {published && (
              <p className="text-sm text-ink-soft">
                {draft.publishedRevision === draft.revision ? "The saved draft matches the published version." : "The latest saved edits are still private."}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a href="/admin/media" target="_blank" rel="noopener noreferrer" className="text-sm underline">Open media library</a>
            {(published || !isStandaloneWebsitePage(page)) && <a href={publicSiteUrl(websitePath(page))} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 px-2 text-sm underline">View current website <ExternalLink size={14} aria-hidden /></a>}
            {canPublish && published && <Button type="button" variant="secondary" disabled={dirty || saving} onClick={() => void changePublication("withdraw")}>Take offline</Button>}
            {canPublish && <Button type="button" disabled={dirty || saving || draft.revision === 0 || draft.sections.length === 0 || draft.publishedRevision === draft.revision} onClick={() => void changePublication("publish")}>Publish sections</Button>}
          </div>
        </Card>
      )}
      {surface === "sales" && draft && !loading && (
        <PublicationHistory key={page} page={page} publishedRevision={draft.publishedRevision}
          disabled={dirty || saving} onRestore={(document) => {
            setDraft({ ...document, revision: draft.revision, publishedAt: draft.publishedAt, publishedRevision: draft.publishedRevision });
            setView("preview");
          }} />
      )}
      {loading && <Skeleton className="h-48 w-full" />}
      {!loading && !draft && <Button type="button" onClick={() => setAttempt(attempt + 1)}>Retry loading</Button>}
      {draft && htmlPlacement && htmlPlacement !== "replace" && (
        <Card className="flex flex-wrap items-center justify-between gap-2 border-gold/30 p-4 text-sm text-ink">
          <p>This HTML is set to appear {htmlPlacement === "before" ? "above" : "below"} the existing page. The preview shows your HTML section.</p>
          <Button type="button" size="sm" variant="secondary" disabled={saving}
            onClick={() => setDraft({ ...draft, placement: "replace" })}>Replace the page body</Button>
        </Card>
      )}
      {!loading && draft && draft.sections.length === 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div>
            <h2 className="font-semibold text-ink">This draft has no sections yet</h2>
            <p className="text-sm text-ink-soft">Add a section to start editing. Save draft becomes available after you make a change.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {surface === "sales" && <Button type="button" onClick={() => void startHtmlPage()} disabled={saving}>Paste full HTML page</Button>}
            <Button type="button" variant="secondary" onClick={addSection} disabled={saving}><Plus />Add first section</Button>
          </div>
        </Card>
      )}
      {!loading && draft && view === "edit" && (
        <fieldset className="space-y-4" disabled={saving}>
          <Card className="website-builder-toolbar p-4 sm:p-5">
            <Field label="Title">
              <Input maxLength={200} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </Field>
            {surface === "sales" && !isStandaloneWebsitePage(page) && (
              <BuilderSelect label="Section placement" value={draft.placement ?? "after"}
                onChange={(value) => setDraft({ ...draft, placement: value as WebsiteDraft["placement"] })}
                choices={options({ after: "Below the existing page", before: "Above the existing page", replace: "Replace the page body" })} />
            )}
            <div className="col-span-full">
              {page === "club" && surface === "sales" && (
                <p className="mb-3 text-sm text-ink-soft">Pricing entered in HTML is page copy. Verify the actual payment options in Preview checkout before publishing.</p>
              )}
              <WebsiteColorFields page colors={draft.colors} onChange={(colors) => setDraft({ ...draft, colors })} />
            </div>
          </Card>
          {draft.sections.map((section, index) => (
            <Card key={section.id} className="space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                <h2 className="font-semibold text-ink">{kinds[section.kind]}</h2>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" aria-label="Move section up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></Button>
                  <Button type="button" variant="ghost" size="sm" aria-label="Move section down" disabled={index === draft.sections.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
                  <Button type="button" variant="ghost" size="sm" aria-label="Remove section" onClick={() => setDraft({ ...draft, sections: draft.sections.filter((item) => item.id !== section.id) })}><Trash2 /></Button>
                </div>
              </div>
              {section.kind === "calculator" ? <p>The Club curriculum slider uses the same calculation as the original Club page.</p> : <>
              <div className="website-builder-section-fields">
                <Field label={section.kind === "faq" ? "Question" : "Heading"}>
                  <Input maxLength={200} value={section.heading} onChange={(e) => updateSection(section.id, "heading", e.target.value)} />
                </Field>
                <BuilderSelect label="Background" value={section.appearance ?? "ivory"}
                  onChange={(value) => updateSection(section.id, "appearance", value)}
                  choices={options({ ivory: "Ivory", tinted: "Soft accent", dark: "Dark" })} />
              </div>
              <Field label={section.kind === "faq" ? "Answer" : section.kind === "html" ? "HTML code" : "Content"}
                hint={section.kind === "html"
                  ? "Paste a complete HTML document or fragment (up to 200,000 characters). Use class selectors, inline styles, width-based media queries, native video and checkout links. On the Club page, insert <div data-boss-component=\"club-calculator\"></div> for the curriculum calculator. Scripts, forms and iframes are removed."
                  : ["resources", "roadmap"].includes(section.kind) ? "Enter one item per line." : undefined}>
                <Textarea rows={section.kind === "html" ? 10 : 3} className={section.kind === "html" ? "font-mono" : undefined}
                  spellCheck={section.kind !== "html"} maxLength={section.kind === "html" ? 200000 : 6000} value={section.body} onChange={(e) => updateSection(section.id, "body", e.target.value)} />
              </Field>
              <WebsiteColorFields colors={section.colors} onChange={(colors) => updateSectionColors(section.id, colors)} />
              {["image", "gallery", "video"].includes(section.kind) && <>
                <Field label={section.kind === "gallery" ? "Image URLs" : "Media URL"} hint="Use a public Boss Clinician Media Library link. For galleries, enter one URL per line.">
                  <Textarea rows={2} maxLength={4000} value={section.media} onChange={(e) => updateSection(section.id, "media", e.target.value)} />
                </Field>
                <Field label="Media descriptions" hint="For galleries, enter the descriptions in the same order as the URLs.">
                  <Textarea rows={2} maxLength={300} value={section.alt} onChange={(e) => updateSection(section.id, "alt", e.target.value)} />
                </Field>
              </>}
              {["offer", "button"].includes(section.kind) && <>
                <Field label="Button text"><Input maxLength={120} value={section.label} onChange={(e) => updateSection(section.id, "label", e.target.value)} /></Field>
                <Field label="Button destination" hint="Saved for review. Preview buttons are disabled.">
                  <Input maxLength={2000} value={section.destination} onChange={(e) => updateSection(section.id, "destination", e.target.value)} />
                </Field>
              </>}
              </>}
            </Card>
          ))}
          {surface === "sales" && draft.sections.length > 0 &&
            !(draft.sections.length === 1 && draft.sections[0].kind === "html" &&
              (draft.placement === "replace" || isStandaloneWebsitePage(page))) && (
              <Button type="button" variant="secondary" onClick={() => void startHtmlPage()}>Paste full HTML page</Button>
            )}
          <Card className="website-builder-new-page p-4 sm:p-5">
            <BuilderSelect label="Section type" value={kind} onChange={(value) => setKind(value as SectionKind)}
              choices={options(kinds)} />
            <Button type="button" disabled={draft.sections.length >= 40} onClick={addSection}><Plus />Add section</Button>
          </Card>
        </fieldset>
      )}
      {!loading && draft && view === "preview" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink-soft">Preview shows your draft sections. Continue editing to make changes.</p>
            <Button type="button" variant="secondary" onClick={() => setView("edit")}><Pencil />Continue editing</Button>
          </div>
          <BuilderSelect label="Screen size" value={device} onChange={(value) => setDevice(value as keyof typeof widths)}
            choices={Object.keys(widths).map((value) => ({ value, label: value }))} className="w-fit min-w-44" />
          <div className="website-builder-preview-canvas">
            <article aria-label="Private draft preview" className="website-draft-frame" style={{ width: widths[device] }}>
              <p className="pb-2 text-sm text-ink-soft">{surfaces[surface]} preview</p>
              <WebsiteSections document={{ ...draft, title: draft.title || "Untitled draft" }} page={page}
                preview standalone={isStandaloneWebsitePage(page) || draft.placement === "replace"} />
            </article>
          </div>
        </div>
      )}
      {confirmDialog}
    </div>
  );
}
