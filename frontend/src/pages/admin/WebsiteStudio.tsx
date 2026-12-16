import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ExternalLink, FileStack, LayoutTemplate, Plus, Search, Settings2, Type } from "lucide-react";
import { adminApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatRelative } from "@/lib/format";
import { publicSiteUrl } from "@/lib/siteOrigins";
import { siteTextApi, siteTextErrorMessage, type SiteTextSummary } from "@/lib/siteTextApi";
import { EDITED_ELSEWHERE, NOT_YET, SITE_TEXT_PAGES } from "@/siteText/pages";
import { websitePages, websitePath } from "@/components/website/websitePages";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  chipRowStyles,
  EmptyState,
  ErrorNotice,
  Field,
  Input,
  PageHeader,
  Skeleton,
} from "./ui/primitives";
import { humanizeKey } from "./ui/friendly";
import { useConfirm } from "./ui/Dialog";
import { PageSettingsEditor, type PageSummary } from "./PagesAdmin";
import { WebsiteBuilderPanel } from "./WebsiteDrafts";

// The words editor draws the real public page as its preview, so its bundle
// (and every page component it can show) loads only when the Text tab opens.
const TextEditor = lazy(() => import("./WebsiteText").then((m) => ({ default: m.PageEditor })));

/**
 * Website › Website Editing Studio.
 *
 * One place for every change to a website page. It replaced three screens —
 * "Website Pages" (page title, Google description, stored page words), "Website
 * text" (click-to-edit words with publish and version history) and the page
 * builder (builder drafts, custom /pages/… pages, publish / take offline) —
 * and each of them lives on here unchanged as a tab of the selected page.
 *
 * Address: /admin/pages/:page?tab=text|settings|builder. The older addresses
 * (/admin/website-text[/:page], /admin/pages/drafts) still land here.
 */

export type StudioTab = "text" | "settings" | "builder";

const TABS: { id: StudioTab; label: string; icon: typeof Type; blurb: string }[] = [
  { id: "text", label: "Text", icon: Type, blurb: "Click words in a preview, save, publish, put back earlier versions." },
  { id: "settings", label: "Page settings & SEO", icon: Settings2, blurb: "Page title, Google description and stored page words." },
  { id: "builder", label: "Page builder", icon: LayoutTemplate, blurb: "Sections, full HTML, colours, publish or take offline." },
];

type Filter = "all" | StudioTab | "custom";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "text", label: "Text" },
  { id: "settings", label: "Settings & SEO" },
  { id: "builder", label: "Page builder" },
  { id: "custom", label: "Custom pages" },
];

interface StudioPage {
  key: string;
  label: string;
  path: string;
  blurb?: string;
  tabs: StudioTab[];
  custom: boolean;
  updatedAt?: string;
  text?: SiteTextSummary;
}

/** Every page any of the three editors can change, merged by its key. */
export function buildStudioPages(
  dbPages: PageSummary[],
  customPages: Record<string, string>,
  textSummary: SiteTextSummary[],
): StudioPage[] {
  const byKey = new Map<string, StudioPage>();
  const entry = (key: string): StudioPage => {
    let found = byKey.get(key);
    if (!found) {
      found = { key, label: "", path: "", tabs: [], custom: key.startsWith("custom:") };
      byKey.set(key, found);
    }
    return found;
  };
  const textByPage = new Map(textSummary.map((row) => [row.page, row]));
  for (const page of SITE_TEXT_PAGES) {
    const item = entry(page.key);
    item.label = page.label;
    item.path = page.path;
    item.blurb = page.blurb;
    item.tabs.push("text");
    item.text = textByPage.get(page.key);
  }
  for (const page of dbPages) {
    const item = entry(page.slug);
    item.label ||= page.title || humanizeKey(page.slug);
    item.path ||= page.slug === "home" ? "/" : "/" + page.slug;
    item.updatedAt = page.updatedAt;
    item.tabs.push("settings");
  }
  for (const [key, label] of Object.entries({ ...websitePages, ...customPages })) {
    const item = entry(key);
    item.label ||= label || key.replace(/^custom:/, "");
    item.path ||= websitePath(key);
    item.tabs.push("builder");
  }
  const order: StudioTab[] = ["text", "settings", "builder"];
  return Array.from(byKey.values())
    .map((item) => ({ ...item, tabs: order.filter((tab) => item.tabs.includes(tab)) }))
    .sort((a, b) => Number(a.custom) - Number(b.custom) || a.label.localeCompare(b.label));
}

const CUSTOM_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export default function WebsiteStudio() {
  const { page: pageParam } = useParams();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const [confirm, confirmDialog] = useConfirm();

  const [dbPages, setDbPages] = useState<PageSummary[] | null>(null);
  const [customPages, setCustomPages] = useState<Record<string, string>>({});
  const [textSummary, setTextSummary] = useState<SiteTextSummary[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [createError, setCreateError] = useState("");

  const filter = (FILTERS.some((f) => f.id === search.get("filter")) ? search.get("filter") : "all") as Filter;
  const selectedKey = pageParam ?? null;

  const addError = (message: string) => setErrors((list) => (list.includes(message) ? list : [...list, message]));

  const loadDbPages = useCallback(() => {
    adminApi.pagesList().then(setDbPages).catch(() => {
      setDbPages([]);
      addError("We couldn't load your pages. Try refreshing the page.");
    });
  }, []);
  const loadTextSummary = useCallback(() => {
    siteTextApi.list().then(setTextSummary).catch((err) => addError(siteTextErrorMessage(err)));
  }, []);

  useEffect(() => {
    loadDbPages();
    loadTextSummary();
    adminApi.websiteDraftPages()
      .then((result) => setCustomPages((current) => ({ ...Object.fromEntries(result.map((e) => [e.page, e.title])), ...current })))
      .catch(() => addError("We couldn't load your custom pages."));
  }, [loadDbPages, loadTextSummary]);

  // A custom page opened by address before it was ever saved is still a page.
  const pages = useMemo(() => {
    const custom = { ...customPages };
    if (selectedKey?.startsWith("custom:") && !(selectedKey in custom)) custom[selectedKey] = selectedKey.slice(7);
    return buildStudioPages(dbPages ?? [], custom, textSummary);
  }, [dbPages, customPages, textSummary, selectedKey]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return pages.filter((page) => {
      if (filter === "custom" ? !page.custom : filter !== "all" && !page.tabs.includes(filter)) return false;
      return !needle || `${page.label} ${page.path} ${page.blurb ?? ""}`.toLowerCase().includes(needle);
    });
  }, [pages, filter, query]);

  const selected = pages.find((page) => page.key === selectedKey) ?? null;
  const requestedTab = search.get("tab") as StudioTab | null;
  const tab: StudioTab | null = selected
    ? requestedTab && selected.tabs.includes(requestedTab) ? requestedTab : selected.tabs[0] ?? null
    : null;

  // Unsaved work, per tab, as each editor reports it.
  const dirty = useRef<Record<StudioTab, boolean>>({ text: false, settings: false, builder: false });
  const reporters = useMemo(() => ({
    text: (value: boolean) => { dirty.current.text = value; },
    settings: (value: boolean) => { dirty.current.settings = value; },
    builder: (value: boolean) => { dirty.current.builder = value; },
  }), []);

  // Tabs stay mounted once opened, so moving between them never loses edits.
  const [visited, setVisited] = useState<{ key: string | null; tabs: StudioTab[] }>({ key: null, tabs: [] });
  useEffect(() => {
    if (!tab) return;
    setVisited((v) => (v.key !== selectedKey ? { key: selectedKey, tabs: [tab] } : v.tabs.includes(tab) ? v : { key: v.key, tabs: [...v.tabs, tab] }));
  }, [selectedKey, tab]);
  const mounted = (id: StudioTab) => id === tab || (visited.key === selectedKey && visited.tabs.includes(id));

  const leaveOk = async () => {
    if (!Object.values(dirty.current).some(Boolean)) return true;
    return confirm({
      title: "Leave without saving?",
      description: "The changes you've made to this page will be lost.",
      confirmLabel: "Yes, leave it",
      destructive: true,
    });
  };

  const withParams = (next: Record<string, string | null>) => {
    const params = new URLSearchParams(search);
    for (const [key, value] of Object.entries(next)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const text = params.toString();
    return text ? `?${text}` : "";
  };

  const openPage = async (key: string, nextTab?: StudioTab) => {
    if (key === selectedKey && !nextTab) return;
    if (key !== selectedKey && !(await leaveOk())) return;
    navigate(`/admin/pages/${encodeURIComponent(key)}${withParams({ tab: nextTab ?? null })}`);
  };

  const pickTab = (next: StudioTab) => setSearch((params) => {
    const copy = new URLSearchParams(params);
    copy.set("tab", next);
    return copy;
  }, { replace: true });

  const setFilter = (next: Filter) => setSearch((params) => {
    const copy = new URLSearchParams(params);
    if (next === "all") copy.delete("filter");
    else copy.set("filter", next);
    return copy;
  }, { replace: true });

  const createPage = async () => {
    const slug = newSlug.trim().toLowerCase();
    if (slug.length > 60 || !CUSTOM_SLUG.test(slug)) {
      setCreateError("Use up to 60 letters or numbers separated by hyphens for the page URL.");
      return;
    }
    setCreateError("");
    const key = "custom:" + slug;
    if (key !== selectedKey && !(await leaveOk())) return;
    setCustomPages((current) => ({ ...current, [key]: current[key] ?? slug }));
    setNewSlug("");
    navigate(`/admin/pages/${encodeURIComponent(key)}${withParams({ tab: "builder" })}`);
  };

  const onBuilderSaved = useCallback((key: string, title: string) => {
    if (key.startsWith("custom:")) setCustomPages((current) => ({ ...current, [key]: title }));
  }, []);

  return (
    <div className="space-y-6">
      {confirmDialog}
      <PageHeader
        eyebrow="Website"
        title="Website Editing Studio"
        description="Pick a page, then change its words, its title and Google description, or its builder sections — all from here."
      />
      {errors.map((message) => <ErrorNotice key={message} message={message} />)}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* --------------------------------------------------- Page picker */}
        <Card className="lg:sticky lg:top-4">
          <CardHeader title="Your pages" subtitle={`${pages.length} editable ${pages.length === 1 ? "page" : "pages"}`} icon={<FileStack className="size-4" />} />
          <div className="space-y-3 border-b border-hairline/60 px-3 pb-3">
            <label className="relative block">
              <span className="sr-only">Find a page</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a page" className="pl-10" />
            </label>
            <div className={chipRowStyles} role="group" aria-label="Show pages you can edit with">
              {FILTERS.map((f) => (
                <Chip key={f.id} selected={filter === f.id} onClick={() => setFilter(f.id)} className="min-h-8 px-3">
                  {f.label}
                </Chip>
              ))}
            </div>
          </div>
          {dbPages === null ? (
            <div className="space-y-2 p-3">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : visible.length === 0 ? (
            <p className="p-4 text-sm text-ink-soft">No pages match.</p>
          ) : (
            <ul className="max-h-[60vh] space-y-0.5 overflow-y-auto p-2" aria-label="Pages">
              {visible.map((page) => {
                const active = page.key === selectedKey;
                return (
                  <li key={page.key}>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => void openPage(page.key)}
                      className={cn(
                        "w-full rounded-lg px-3 py-2.5 text-left transition-colors",
                        active ? "bg-lilac-tint" : "hover:bg-cream",
                      )}
                    >
                      <span className={cn("block truncate text-sm", active ? "font-semibold text-plum-deep" : "text-ink")}>
                        {page.label}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.68rem] text-ink-soft">
                        <span className="truncate">{page.path}</span>
                        {page.updatedAt && <span>· Last edited {formatRelative(page.updatedAt)}</span>}
                      </span>
                      {(page.text?.hasUnpublished || page.text?.publishedChanges) ? (
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          {page.text?.publishedChanges ? <Badge tone="green">{page.text.publishedChanges} live {page.text.publishedChanges === 1 ? "change" : "changes"}</Badge> : null}
                          {page.text?.hasUnpublished ? <Badge tone="gold">Not published yet</Badge> : null}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <form
            className="space-y-2 border-t border-hairline/60 p-3"
            onSubmit={(e) => { e.preventDefault(); void createPage(); }}
          >
            <Field label="New page URL" hint="Published pages live under /pages/." error={createError || undefined}>
              <Input value={newSlug} maxLength={60} placeholder="private-practice-roadmap" onChange={(e) => setNewSlug(e.target.value)} />
            </Field>
            <Button type="submit" variant="secondary" size="sm" disabled={!newSlug.trim()} className="w-full">
              <Plus /> Create page
            </Button>
          </form>
        </Card>

        {/* --------------------------------------------------- Workspace */}
        {!selected ? (
          selectedKey && dbPages !== null ? (
            <Card>
              <EmptyState
                icon={<FileStack />}
                title="That page can't be edited here"
                description="Pick one from the list."
              />
            </Card>
          ) : (
            <Overview />
          )
        ) : (
          <div className="min-w-0 space-y-4">
            <Card className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl text-ink">{selected.label}</h2>
                <p className="mt-0.5 text-xs text-ink-soft">{selected.path}{selected.blurb ? ` · ${selected.blurb}` : ""}</p>
              </div>
              {!selected.custom && (
                <Button variant="secondary" size="sm" asChild>
                  <a href={publicSiteUrl(selected.path)} target="_blank" rel="noreferrer">
                    <ExternalLink aria-hidden /> View live page
                  </a>
                </Button>
              )}
            </Card>

            <div role="tablist" aria-label="What to edit" className="flex flex-wrap gap-1 rounded-2xl border border-hairline bg-white/[0.02] p-1">
              {TABS.filter((t) => selected.tabs.includes(t.id)).map((t) => {
                const Icon = t.icon;
                const active = t.id === tab;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    id={`studio-tab-${t.id}`}
                    aria-selected={active}
                    aria-controls={`studio-panel-${t.id}`}
                    title={t.blurb}
                    onClick={() => pickTab(t.id)}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum/40",
                      active ? "bg-brand-gradient text-[#FFFFFF]" : "text-ink-soft hover:bg-cream hover:text-ink",
                    )}
                  >
                    <Icon className="size-4" aria-hidden /> {t.label}
                  </button>
                );
              })}
            </div>

            {selected.tabs.map((id) => mounted(id) && (
              <section
                key={`${selected.key}:${id}`}
                role="tabpanel"
                id={`studio-panel-${id}`}
                aria-labelledby={`studio-tab-${id}`}
                hidden={id !== tab}
              >
                {id === "text" && (
                  <Suspense fallback={<Skeleton className="h-[70vh] w-full" />}>
                    <TextEditor pageKey={selected.key} embedded onDirtyChange={reporters.text} />
                  </Suspense>
                )}
                {id === "settings" && (
                  <PageSettingsEditor slug={selected.key} onSaved={loadDbPages} onDirtyChange={reporters.settings} />
                )}
                {id === "builder" && (
                  <WebsiteBuilderPanel page={selected.key} onSaved={onBuilderSaved} onDirtyChange={reporters.builder} />
                )}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** What the studio shows before a page is picked. */
function Overview() {
  return (
    <div className="min-w-0 space-y-5">
      <Card className="p-5">
        <h2 className="text-base font-semibold text-ink">Pick a page to start</h2>
        <p className="mt-1 text-sm text-ink-soft">Each page opens with the editors it supports:</p>
        <ul className="mt-3 grid gap-3 sm:grid-cols-3">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <li key={t.id} className="rounded-xl border border-hairline/60 bg-white/[0.02] p-4">
                <span className="flex items-center gap-2 text-sm font-semibold text-ink"><Icon className="size-4" aria-hidden /> {t.label}</span>
                <span className="mt-1 block text-xs text-ink-soft">{t.blurb}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      <div className="grid gap-5 xl:grid-cols-2">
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
          <h2 className="text-base font-semibold text-ink">Words not editable here yet</h2>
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
