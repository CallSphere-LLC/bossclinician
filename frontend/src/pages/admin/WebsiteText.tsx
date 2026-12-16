import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, ExternalLink, History, RotateCcw, Search, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { siteTextApi, siteTextErrorMessage, type SiteTextPageState, type SiteTextSummary } from "@/lib/siteTextApi";
import { publicSiteUrl } from "@/lib/siteOrigins";
import { PublishedWebsite } from "@/components/website/PublishedWebsite";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/cn";
import type { SiteTextField, SiteTextOverrides } from "@/siteText/core";
import { applySiteText } from "@/siteText/runtime";
import {
  EDITED_ELSEWHERE,
  NOT_YET,
  SITE_TEXT_PAGES,
  loadPageFields,
  siteTextPage,
  type SiteTextPage,
} from "@/siteText/pages";
import { Badge, Button, Card, ErrorNotice, Input, PageHeader, Skeleton, Textarea } from "./ui/primitives";
import { useConfirm } from "./ui/Dialog";
import "./websiteText.css";

/**
 * Website › Website text.
 *
 * Pick a page, click any words in the preview (or find them in the list), type
 * the new words, Save, then Publish. Every publish is kept, and any of them can
 * be put back with one click.
 */
export default function WebsiteText() {
  const { page } = useParams();
  return page ? <PageEditor key={page} pageKey={page} /> : <PageList />;
}

/* ------------------------------------------------------------- Page list */

function PageList() {
  const [summary, setSummary] = useState<SiteTextSummary[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    siteTextApi.list().then(setSummary).catch((err) => setError(siteTextErrorMessage(err)));
  }, []);
  const byPage = useMemo(() => new Map((summary ?? []).map((row) => [row.page, row])), [summary]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Website text"
        description="Change the words on your website. Pick a page, click the words you want to change, then publish."
      />
      {error && <ErrorNotice message={error} />}

      <section aria-labelledby="wt-editable" className="space-y-3">
        <h2 id="wt-editable" className="text-base font-semibold text-ink">Pages you can edit here</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {SITE_TEXT_PAGES.map((page) => {
            const row = byPage.get(page.key);
            return (
              <li key={page.key}>
                <Link
                  to={`/admin/website-text/${page.key}`}
                  className="wt-page-link flex min-h-[6.5rem] flex-col justify-between gap-3 rounded-2xl border border-hairline bg-white/[0.03] p-5 transition-colors hover:border-gold/45 hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                >
                  <span>
                    <span className="block text-[1.02rem] font-semibold text-ink">{page.label}</span>
                    <span className="mt-1 block text-sm text-ink-soft">{page.blurb}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                    <span>{page.path}</span>
                    {row?.publishedChanges ? <Badge tone="green">{row.publishedChanges} live {row.publishedChanges === 1 ? "change" : "changes"}</Badge> : null}
                    {row?.hasUnpublished ? <Badge tone="gold">Not published yet</Badge> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-semibold text-ink">Edited on another screen</h2>
          <ul className="mt-3 divide-y divide-hairline">
            {EDITED_ELSEWHERE.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-ink">{item.label}</span>
                <Link className="font-semibold text-gold hover:underline" to={item.to}>{item.where}</Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="p-5">
          <h2 className="text-base font-semibold text-ink">Not editable here yet</h2>
          <p className="mt-1 text-sm text-ink-soft">These words are still part of the site's code. Ask your web team to change them.</p>
          <ul className="mt-3 divide-y divide-hairline">
            {NOT_YET.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-ink">{item.label}</span>
                <span className="text-ink-soft">{item.path}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- Page editor */

type Values = Record<string, string>;

const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function toOverrides(fields: SiteTextField[], values: Values): SiteTextOverrides {
  const overrides: SiteTextOverrides = {};
  for (const field of fields) {
    const value = values[field.key];
    if (value !== undefined && value !== field.original) overrides[field.key] = { value, base: field.original };
  }
  return overrides;
}

function PageEditor({ pageKey }: { pageKey: string }) {
  const page = siteTextPage(pageKey);
  const { user } = useAuth();
  const canPublish = user?.role === "owner" || user?.role === "admin";
  const [confirm, confirmDialog] = useConfirm();

  const [fields, setFields] = useState<SiteTextField[] | null>(null);
  const [state, setState] = useState<SiteTextPageState | null>(null);
  const [values, setValues] = useState<Values>({});
  const [stale, setStale] = useState<{ key: string; base: string; value: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "publish" | "restore">("");
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [replaced, setReplaced] = useState(false);

  const load = useCallback(async () => {
    if (!page) return;
    setError("");
    try {
      const [loaded, pageState] = await Promise.all([loadPageFields(page), siteTextApi.get(page.key)]);
      setFields(loaded.fields);
      setReplaced(loaded.replacedByBuilder);
      setState(pageState);
      const byKey = new Map(loaded.fields.map((field) => [field.key, field]));
      const next: Values = {};
      const missing: { key: string; base: string; value: string }[] = [];
      for (const [key, override] of Object.entries(pageState.draft.overrides)) {
        const field = byKey.get(key);
        if (field && field.original === override.base) next[key] = override.value;
        else missing.push({ key, base: override.base, value: override.value });
      }
      setValues(next);
      setStale(missing);
    } catch (err) {
      setError(siteTextErrorMessage(err));
    }
  }, [page]);

  useEffect(() => { void load(); }, [load]);

  const overrides = useMemo(() => (fields ? toOverrides(fields, values) : {}), [fields, values]);
  const valueOf = useCallback((field: SiteTextField) => values[field.key] ?? field.original, [values]);
  const savedJson = useMemo(() => {
    if (!state || !fields) return "";
    const known = new Set(fields.map((field) => field.key));
    return JSON.stringify(Object.fromEntries(Object.entries(state.draft.overrides).filter(([key]) => known.has(key)).sort()));
  }, [state, fields]);
  const currentJson = useMemo(() => JSON.stringify(Object.fromEntries(Object.entries(overrides).sort())), [overrides]);
  const dirty = fields !== null && currentJson !== savedJson;
  const liveJson = useMemo(() => JSON.stringify(Object.fromEntries(Object.entries(state?.live?.overrides ?? {}).sort())), [state]);
  const unpublished = !dirty && state !== null && state.draft.revision > 0 && savedJson !== liveJson;

  // The preview shows the working copy: lay it over the content objects, then
  // remount the page. Debounced so typing stays smooth.
  useEffect(() => {
    if (!fields) return;
    const timer = setTimeout(() => {
      void applySiteText(overrides).then(() => setPreviewKey((key) => key + 1));
    }, 350);
    return () => clearTimeout(timer);
  }, [overrides, fields]);
  // Leave the admin's copy of the content exactly as shipped.
  useEffect(() => () => { void applySiteText({}); }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!page) {
    return (
      <div className="space-y-4">
        <BackLink />
        <ErrorNotice message="That page can't be edited here. Pick one from the list." />
      </div>
    );
  }


  const save = async (): Promise<SiteTextPageState | null> => {
    if (!state) return null;
    setBusy("save");
    try {
      const next = await siteTextApi.save(page.key, state.draft.revision, overrides);
      setState(next);
      setStale([]);
      toast.success("Saved. Nothing changes on your website until you publish.");
      return next;
    } catch (err) {
      toast.error(siteTextErrorMessage(err));
      return null;
    } finally {
      setBusy("");
    }
  };

  const publish = async () => {
    let current = state;
    if (dirty || !current || current.draft.revision === 0) current = await save();
    if (!current) return;
    const ok = await confirm({
      title: `Publish ${page.label}?`,
      description: `Your changed words go live on ${page.path} straight away. You can undo this later from "Earlier versions".`,
      confirmLabel: "Publish",
    });
    if (!ok) return;
    setBusy("publish");
    try {
      setState(await siteTextApi.publish(page.key, current.draft.revision));
      toast.success("Published. Your website now shows the new words.");
    } catch (err) {
      toast.error(siteTextErrorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const restore = async (id: number, when: string) => {
    const ok = await confirm({
      title: "Put this version back?",
      description: `The page goes back to the words it had on ${when}. Your current words are kept in the history.`,
      confirmLabel: "Put it back",
    });
    if (!ok) return;
    setBusy("restore");
    try {
      await siteTextApi.restore(page.key, id);
      await load();
      toast.success("Done. That version is live again.");
    } catch (err) {
      toast.error(siteTextErrorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const restoreOriginal = async () => {
    const ok = await confirm({
      title: "Put back the original words?",
      description: "Every change you made to this page comes off the website. Your versions stay in the history, so you can put them back later.",
      confirmLabel: "Put the original back",
    });
    if (!ok) return;
    setBusy("restore");
    try {
      await siteTextApi.restore(page.key, "original");
      await load();
      toast.success("Done. The page shows its original words again.");
    } catch (err) {
      toast.error(siteTextErrorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const discard = async () => {
    const ok = await confirm({
      title: "Throw away unpublished changes?",
      description: "The editor goes back to the words that are live on your website now.",
      confirmLabel: "Throw away",
      destructive: true,
    });
    if (!ok) return;
    try {
      await siteTextApi.discard(page.key);
      await load();
    } catch (err) {
      toast.error(siteTextErrorMessage(err));
    }
  };

  const pick = (key: string) => {
    setSelected(key);
    setQuery("");
    requestAnimationFrame(() => {
      const input = document.getElementById(fieldDomId(key)) as HTMLTextAreaElement | null;
      input?.scrollIntoView({ block: "center", behavior: "smooth" });
      input?.focus({ preventScroll: true });
    });
  };

  return (
    <div className="space-y-5">
      {confirmDialog}
      <BackLink />
      <PageHeader
        title={page.label}
        description="Click any words in the preview to change them. Saving keeps your changes private; publishing puts them on your website."
        actions={
          <>
            <Button variant="ghost" onClick={() => setShowHistory((open) => !open)} aria-expanded={showHistory}>
              <History aria-hidden /> Earlier versions
            </Button>
            <Button variant="secondary" asChild>
              <a href={publicSiteUrl(page.path)} target="_blank" rel="noreferrer">
                <ExternalLink aria-hidden /> View live page
              </a>
            </Button>
            <Button variant="secondary" onClick={() => void save()} disabled={!dirty || busy !== ""}>
              {busy === "save" ? "Saving…" : dirty ? "Save draft" : "Saved"}
            </Button>
            {canPublish && (
              <Button onClick={() => void publish()} disabled={busy !== "" || (!dirty && !unpublished)}>
                {busy === "publish" ? "Publishing…" : "Publish"}
              </Button>
            )}
          </>
        }
      />
      {!canPublish && (
        <p className="text-sm text-ink-soft">You can save changes. The owner or an admin publishes them.</p>
      )}
      {error && <ErrorNotice message={error} />}
      {replaced && (
        <p className="rounded-xl border border-hairline bg-white/[0.03] px-4 py-3 text-sm text-ink-soft">
          This page is shown from the page builder, so the words below are the page builder's. Changes made here are
          laid over them and survive the next page-builder publish as long as the sentence itself is not rewritten there.
        </p>
      )}
      {unpublished && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gold/40 bg-gold/[0.07] px-4 py-3 text-sm text-ink">
          <span>You have saved changes that are not on your website yet.</span>
          <Button variant="ghost" size="sm" onClick={() => void discard()}><Undo2 aria-hidden /> Throw them away</Button>
        </div>
      )}
      {stale.length > 0 && (
        <div className="rounded-xl border border-hairline bg-white/[0.03] px-4 py-3 text-sm text-ink-soft">
          {stale.length === 1 ? "One earlier change no longer matches" : `${stale.length} earlier changes no longer match`} the
          page, because the original words were updated on the site since. They are not shown on the website. Saving
          removes them; re-type the change if you still want it.
          <ul className="mt-2 space-y-1.5">
            {stale.map((item) => (
              <li key={item.key} className="break-words">
                <span className="text-ink">“{item.value}”</span> (was “{item.base}”)
              </li>
            ))}
          </ul>
        </div>
      )}
      {showHistory && state && (
        <Card className="p-5">
          <h2 className="text-base font-semibold text-ink">Earlier versions</h2>
          {state.history.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">Nothing has been published from here yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-hairline">
              {state.history.map((version, index) => {
                const when = new Date(version.publishedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
                return (
                  <li key={version.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <span className="text-ink">
                      {when}
                      <span className="text-ink-soft">
                        {" · "}{version.changeCount} changed {version.changeCount === 1 ? "piece" : "pieces"} of text
                        {version.publishedBy ? ` · ${version.publishedBy}` : ""}
                        {version.restoredFrom ? " · put back from an earlier version" : ""}
                      </span>
                    </span>
                    {index === 0 ? (
                      <Badge tone="green">Live now</Badge>
                    ) : canPublish ? (
                      <Button variant="secondary" size="sm" disabled={busy !== ""} onClick={() => void restore(version.id, when)}>
                        <RotateCcw aria-hidden /> Put this version back
                      </Button>
                    ) : null}
                  </li>
                );
              })}
              {canPublish && state.history.length > 0 && state.history[0].changeCount > 0 && (
                <li className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <span className="text-ink">The original words<span className="text-ink-soft"> · as the website was built, with none of your changes</span></span>
                  <Button variant="secondary" size="sm" disabled={busy !== ""} onClick={() => void restoreOriginal()}>
                    <RotateCcw aria-hidden /> Put the original words back
                  </Button>
                </li>
              )}
            </ul>
          )}
        </Card>
      )}

      {!fields ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <Skeleton className="h-[70vh]" />
          <Skeleton className="h-[70vh]" />
        </div>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <Preview
            page={page}
            fields={fields}
            valueOf={valueOf}
            selected={selected}
            onPick={pick}
            renderKey={previewKey}
          />
          <FieldPanel
            fields={fields}
            values={values}
            selected={selected}
            query={query}
            onQuery={setQuery}
            onSelect={setSelected}
            onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
            onReset={(key) => setValues((current) => {
              const next = { ...current };
              delete next[key];
              return next;
            })}
          />
        </div>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link to="/admin/website-text" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink-soft hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden /> All pages
    </Link>
  );
}

const fieldDomId = (key: string) => "wt-field-" + key.replace(/[^A-Za-z0-9_-]/g, "_");

/* --------------------------------------------------------------- Preview */

class PreviewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed
      ? <p className="p-6 text-sm text-ink-soft">The preview couldn't be drawn. You can still change the words in the list on the right.</p>
      : this.props.children;
  }
}

const lazyPages = new Map<string, ReturnType<typeof lazy>>();
function pageComponent(page: SiteTextPage) {
  let found = lazyPages.get(page.key);
  if (!found) {
    found = lazy(page.component);
    lazyPages.set(page.key, found);
  }
  return found;
}

/** The text-bearing elements a click can land on. */
const PICKABLE = "h1,h2,h3,h4,h5,h6,p,li,a,button,blockquote,figcaption,summary,dt,dd,span,strong,em,small,label,td,th,div";

function Preview({
  page,
  fields,
  valueOf,
  selected,
  onPick,
  renderKey,
}: {
  page: SiteTextPage;
  fields: SiteTextField[];
  valueOf: (field: SiteTextField) => string;
  selected: string | null;
  onPick: (key: string) => void;
  renderKey: number;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const PageComponent = pageComponent(page);
  const textFields = useMemo(() => fields.filter((field) => field.kind !== "link"), [fields]);

  /** The field whose words an element shows: exact first, then the longest contained. */
  const fieldFor = useCallback((start: Element | null): string | null => {
    let element: Element | null = start;
    for (let depth = 0; element && depth < 6; depth++, element = element.parentElement) {
      if (element === frame.current) break;
      const text = normalize(element.textContent ?? "");
      if (!text) continue;
      const exact = textFields.find((field) => normalize(valueOf(field)) === text);
      if (exact) return exact.key;
    }
    const text = normalize(start?.textContent ?? "");
    let best: SiteTextField | null = null;
    for (const field of textFields) {
      const value = normalize(valueOf(field));
      if (value.length > 2 && text.includes(value) && (!best || value.length > normalize(valueOf(best)).length)) best = field;
    }
    return best?.key ?? null;
  }, [textFields, valueOf]);

  // Mark the chosen field's words in the preview. The preview frame scrolls
  // to them only when she picks a different field, never while she types.
  const lastScrolled = useRef<string | null>(null);
  useEffect(() => {
    const root = frame.current;
    if (!root) return;
    const timer = setTimeout(() => {
      root.querySelectorAll(".wt-selected").forEach((node) => node.classList.remove("wt-selected"));
      const field = fields.find((item) => item.key === selected);
      if (!field || field.kind === "link") return;
      const wanted = normalize(valueOf(field));
      const match = Array.from(root.querySelectorAll<HTMLElement>(PICKABLE))
        .find((node) => normalize(node.textContent ?? "") === wanted);
      if (!match) return;
      match.classList.add("wt-selected");
      if (lastScrolled.current !== selected) {
        lastScrolled.current = selected;
        const offset = match.getBoundingClientRect().top - root.getBoundingClientRect().top;
        root.scrollTo({ top: root.scrollTop + offset - root.clientHeight / 3, behavior: "smooth" });
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [selected, fields, valueOf, renderKey]);

  return (
    <div className="overflow-hidden rounded-2xl border border-hairline">
      <div className="flex items-center gap-2 border-b border-hairline bg-white/[0.03] px-4 py-2.5 text-xs text-ink-soft">
        <span className="font-semibold text-ink">Preview</span>
        <span>· click any words to change them · links don't open here</span>
      </div>
      <div
        ref={frame}
        className="wt-preview theme-luxe max-h-[78vh] overflow-y-auto bg-night-deep"
        onClickCapture={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const key = fieldFor(event.target as Element);
          if (key) onPick(key);
          else toast.message("Those words can't be changed here yet.");
        }}
        onSubmitCapture={(event) => event.preventDefault()}
      >
        <PreviewBoundary>
          <Suspense fallback={<Skeleton className="m-6 h-[60vh]" />}>
            {page.builderPage
              ? <PublishedWebsite page={page.builderPage}><PageComponent /></PublishedWebsite>
              : <PageComponent />}
          </Suspense>
        </PreviewBoundary>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ Field panel */

function FieldPanel({
  fields,
  values,
  selected,
  query,
  onQuery,
  onSelect,
  onChange,
  onReset,
}: {
  fields: SiteTextField[];
  values: Values;
  selected: string | null;
  query: string;
  onQuery: (value: string) => void;
  onSelect: (key: string) => void;
  onChange: (key: string, value: string) => void;
  onReset: (key: string) => void;
}) {
  const sections = useMemo(() => {
    const needle = normalize(query).toLowerCase();
    const groups = new Map<string, SiteTextField[]>();
    for (const field of fields) {
      const value = values[field.key] ?? field.original;
      if (needle && !value.toLowerCase().includes(needle) && !field.original.toLowerCase().includes(needle)) continue;
      const list = groups.get(field.section) ?? [];
      list.push(field);
      groups.set(field.section, list);
    }
    return Array.from(groups);
  }, [fields, values, query]);
  const selectedSection = fields.find((field) => field.key === selected)?.section;
  const changed = Object.keys(values).filter((key) => {
    const field = fields.find((item) => item.key === key);
    return field && values[key] !== field.original;
  }).length;

  return (
    <aside className="flex max-h-[84vh] flex-col overflow-hidden rounded-2xl border border-hairline bg-white/[0.02]" aria-label="Words on this page">
      <div className="space-y-2 border-b border-hairline p-4">
        <label className="relative block">
          <span className="sr-only">Find words on this page</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" aria-hidden />
          <Input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Find words on this page" className="pl-10" />
        </label>
        <p className="text-xs text-ink-soft">
          {changed === 0 ? "No changes yet." : `${changed} ${changed === 1 ? "piece" : "pieces"} of text changed.`}
        </p>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {sections.length === 0 && <p className="p-4 text-sm text-ink-soft">No words on this page match “{query}”.</p>}
        {sections.map(([section, list]) => (
          <details
            key={section}
            open={Boolean(query) || section === selectedSection || sections.length <= 2}
            className="wt-section group rounded-xl"
          >
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 text-sm font-semibold text-ink hover:bg-white/[0.05]">
              <span className="truncate">{section}</span>
              <span className="shrink-0 text-xs font-normal text-ink-soft">{list.length}</span>
            </summary>
            <div className="space-y-4 px-3 pb-4 pt-1">
              {list.map((field) => {
                const value = values[field.key] ?? field.original;
                const isChanged = value !== field.original;
                const id = fieldDomId(field.key);
                return (
                  <div key={field.key} className={cn("rounded-xl p-2 transition-colors", field.key === selected && "bg-gold/[0.08] ring-1 ring-gold/50")}>
                    <label htmlFor={id} className="mb-1.5 flex items-center justify-between gap-2 text-[0.8rem] font-semibold text-ink">
                      <span>{field.label}</span>
                      {isChanged && <Badge tone="gold">Changed</Badge>}
                    </label>
                    {field.kind === "line" || field.kind === "link" ? (
                      <Input
                        id={id}
                        value={value}
                        onFocus={() => onSelect(field.key)}
                        onChange={(event) => onChange(field.key, event.target.value)}
                        placeholder={field.kind === "link" ? "/apply or https://…" : undefined}
                        inputMode={field.kind === "link" ? "url" : undefined}
                      />
                    ) : (
                      <Textarea
                        id={id}
                        value={value}
                        rows={Math.min(8, Math.max(3, Math.ceil(value.length / 48)))}
                        onFocus={() => onSelect(field.key)}
                        onChange={(event) => onChange(field.key, event.target.value)}
                      />
                    )}
                    {field.kind === "link" && (
                      <p className="mt-1 text-xs text-ink-soft">A page on your site like /apply, or a full https:// address.</p>
                    )}
                    {isChanged && (
                      <div className="mt-1.5 flex flex-wrap items-start justify-between gap-2 text-xs text-ink-soft">
                        <span className="min-w-0 flex-1 break-words">Original: {field.original}</span>
                        <button
                          type="button"
                          className="min-h-9 shrink-0 font-semibold text-gold hover:underline"
                          onClick={() => onReset(field.key)}
                        >
                          Put back the original
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </details>
        ))}
      </div>
    </aside>
  );
}
