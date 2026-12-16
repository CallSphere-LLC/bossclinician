import { isUnavailableUi } from "./lib/hostAccess";
import { initializeSiteTheme } from "./lib/siteTheme";
import { clearLegacyAdminToken } from "./lib/adminTransport";
import { StrictMode, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import App from "./App";
import { enableEntrances } from "./hooks/useEntranceMotion";
import { SSR_PAYLOAD_ID, SsrProvider, type SsrPayload, type SsrRuntime } from "./ssr/context";
import { isPublicRoute, preloadPublicRoute } from "./ssr/preload";
import { applySiteText, SITE_TEXT_SSR_KEY } from "./siteText/runtime";
import "./index.css";
import "./content/starter/source.css";
// Server-rendered routes whose stylesheet must ship in the entry CSS.
// Imported from a page alone, Vite splits these into the route's JS chunk,
// so the SSR document paints /blog, /retreats and /boardroom unstyled until
// that chunk downloads. Imported here they land in the entry stylesheet the
// document already links, after Tailwind's utilities, so the cascade is
// unchanged.
import "./pages/blog.css";
import "./pages/retreats.css";
import "./pages/boardroom.css";

clearLegacyAdminToken();
initializeSiteTheme();

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element not found");
}

/** The loader results the document was rendered from, where there are any. */
function serverPayload(): SsrPayload | null {
  const node = document.getElementById(SSR_PAYLOAD_ID);
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent) as SsrPayload;
  } catch {
    // Unparseable means the document cannot be trusted to describe itself, so
    // the app builds the page from scratch rather than hydrating onto markup it
    // cannot reproduce.
    return null;
  }
}

function tree(runtime: SsrRuntime): ReactNode {
  return (
    <StrictMode>
      <SsrProvider runtime={runtime}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </SsrProvider>
    </StrictMode>
  );
}

const payload = serverPayload();

if (isUnavailableUi(window.location.origin)) {
  // Replace any stale SSR document instead of hydrating its retired page.
  // No page preload, preview handshake, or authentication provider is mounted.
  createRoot(container).render(tree({
    payload: { origin: window.location.origin, indexable: false, data: {} },
    headSink: null,
  }));
} else if (payload) {
  // The page component has to be resolved before React starts, or hydration
  // begins against the route's loading placeholder and React throws away the
  // server's markup — the article the crawler read would be rebuilt from
  // scratch, and the first paint would flicker for everyone else.
  // The `.catch` is not decoration. A browser holding a cached copy of the old
  // index.html after a deploy asks for a chunk that no longer exists; the
  // import rejects, and without this the `.then` never runs — `hydrateRoot` is
  // never called at all and the visitor is left on inert server markup where
  // no menu opens and no button does anything, with only an unhandled
  // rejection to show for it. Hydrating anyway is the lesser failure: React
  // falls back to rendering the page itself, and the worst case becomes a
  // loading state that a refresh (which fetches a current index.html) clears.
  // The owner's published "Website text" edits are laid over the content
  // objects before hydration, exactly as the server did before rendering, so
  // both sides produce the same words.
  void Promise.all([
    preloadPublicRoute(window.location.pathname).catch(() => undefined),
    applySiteText(payload.data[SITE_TEXT_SSR_KEY]),
  ])
    .then(() => {
      hydrateRoot(container, tree({ payload, headSink: null }));
    });
} else {
  // No server render to agree with: the member app and the admin boot straight
  // into the client, so their entrance animations start immediately.
  enableEntrances();
  const start = () => createRoot(container).render(
    tree({
      payload: { origin: window.location.origin, indexable: true, data: {} },
      headSink: null,
    }),
  );
  if (!isPublicRoute(window.location.pathname)) {
    // The member app and the admin carry no marketing copy to wait for (the
    // admin applies her drafts itself, inside its preview).
    start();
  } else {
    // A public page the server did not render (or could not): fetch the
    // published edits first, but never wait long for them — after 1.5 s the
    // page renders with its shipped wording, as it always has.
    let started = false;
    const once = () => { if (!started) { started = true; start(); } };
    setTimeout(once, 1500);
    Promise.resolve()
      .then(() => fetch(((import.meta.env.VITE_API_BASE as string | undefined) ?? "/api") + "/site-text", { credentials: "omit" }))
      .then((res) => (res?.ok ? res.json() : {}))
      // Too late is skipped, not applied: words must not change under a page
      // that has already rendered.
      .then((body: unknown) => (started ? undefined : applySiteText(body)))
      .catch(() => undefined)
      .then(once);
  }
}
