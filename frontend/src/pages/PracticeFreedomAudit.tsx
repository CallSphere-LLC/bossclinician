import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode, type RefObject } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { Seo } from "@/components/Seo";
import { useHoneypot } from "@/components/forms/useHoneypot";
import { API_BASE } from "@/lib/api";
import { cn } from "@/lib/cn";
import { trackFreedomAudit } from "@/lib/freedomAuditAnalytics";
import { FREEDOM_AUDIT_PUBLISHED } from "@/content/practiceFreedomAudit";
import {
  CEO_PRIORITIES,
  FREEDOM_DOMAINS,
  FREEDOM_MULTIPLE,
  FREEDOM_QUESTIONS,
  FREEDOM_SUPPORT,
  LAUNCH_DOMAINS,
  LAUNCH_QUESTIONS,
  LAUNCH_SUPPORT,
  LINKS,
  PRODUCT_CARDS,
  PRODUCT_NOTE,
  RESOURCE_HUB_SUPPORT_HREF,
  SCORECARD_ALIAS_PATH,
  SCORECARD_CONSENT_TEXT,
  SCORECARD_PATH,
  SCORECARD_RESULTS_PATH,
  STAGES,
  domainsFor,
  focusFor,
  isCeoStage,
  isLaunchStage,
  journeyFor,
  productFor,
  scoreScorecard,
  siteHref,
  type AssessmentPath,
  type CeoPriority,
  type ScorecardResult,
  type ScorecardStage,
  type SupportChoice,
} from "@/content/practiceFreedomScorecard";

/**
 * /practice-freedom-audit: the Practice Freedom Scorecard (v5, Yvette 15 Dec
 * 2026), which replaced the Practice Freedom Audit at the same address.
 *
 * Entry (first name + email required, optional unticked marketing box) →
 * stage → CEO priority (group stages only) → eight questions → optional
 * support preference → results. The lead is saved before the first question;
 * the answers are scored again on the server, which emails the requested
 * results whatever the marketing box says. Results live at
 * /practice-freedom-audit/results/:token (a random token, no personal data in
 * the URL) so the results email can link back to them.
 *
 * Program routing follows the answers, never the score: launch / new → Club
 * (Launch Readiness results); team or CEO priority in a group stage →
 * Boardroom (application only, no price); everyone else → Lounge.
 */

type Screen = "entry" | "quiz" | "results" | "loading" | "missing";
/** -2 stage, -1 CEO priority, 0-7 questions, 8 support preference. */
type Step = number;
const STAGE_STEP = -2;
const CEO_STEP = -1;
const SUPPORT_STEP = 8;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function newEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `pfs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function readSource(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const out: Record<string, string> = {};
  for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const value = params.get(key);
    if (value) out[key] = value.replace(/[^\w.\-+ ]/g, "").slice(0, 100);
  }
  return out;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || "Request failed");
  return json;
}

interface Saved {
  firstName: string;
  stage: ScorecardStage;
  ceoPriority: CeoPriority | null;
  path: AssessmentPath;
  answers: number[];
  support: SupportChoice;
  emailSent: boolean;
}

export default function PracticeFreedomAudit() {
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = useParams<{ token?: string }>();
  const [honeypot, honeypotField] = useHoneypot();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [screen, setScreen] = useState<Screen>(token ? "loading" : "entry");
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [leadToken, setLeadToken] = useState<string | null>(null);
  const [stage, setStage] = useState<ScorecardStage | null>(null);
  const [ceoPriority, setCeoPriority] = useState<CeoPriority | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>(() => Array(8).fill(null));
  const [support, setSupport] = useState<SupportChoice>("none");
  const [step, setStep] = useState<Step>(STAGE_STEP);
  const [pick, setPick] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [run, setRun] = useState(0);
  const [source, setSource] = useState<Record<string, string>>({});

  useEffect(() => setSource(readSource()), []);
  const sourceTag = source.utm_source ?? "direct";

  // The nicer alias lands on the one canonical address.
  useEffect(() => {
    if (location.pathname.replace(/\/+$/, "") === SCORECARD_ALIAS_PATH) navigate(`${SCORECARD_PATH}${location.search}`, { replace: true });
  }, [location.pathname, location.search, navigate]);

  // A saved results link (from the email, or after completing).
  useEffect(() => {
    if (!token) return;
    if (saved) {
      setScreen("results");
      return;
    }
    let live = true;
    setScreen("loading");
    fetch(`${API_BASE}/practice-freedom-scorecard/results/${encodeURIComponent(token)}`, { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) throw new Error("missing");
        const body = (await res.json()) as Saved;
        if (!live) return;
        if (!scoreScorecard(body.path, body.answers)) throw new Error("missing");
        setSaved(body);
        setScreen("results");
      })
      .catch(() => live && setScreen("missing"));
    return () => {
      live = false;
    };
  }, [token, saved]);

  useEffect(() => {
    headingRef.current?.focus();
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  }, [screen, step]);

  const launch = stage ? isLaunchStage(stage) : false;
  const questions = launch ? LAUNCH_QUESTIONS : FREEDOM_QUESTIONS;
  const domains = launch ? LAUNCH_DOMAINS : FREEDOM_DOMAINS;

  function goTo(next: Step) {
    setError("");
    setStep(next);
    if (next === STAGE_STEP) setPick(stage);
    else if (next === CEO_STEP) setPick(ceoPriority);
    else if (next === SUPPORT_STEP) setPick(support);
    else setPick(answers[next] === null ? null : String(answers[next]));
  }

  async function submitLead(e: FormEvent) {
    e.preventDefault();
    const name = firstName.trim();
    const address = email.trim();
    if (!name || !EMAIL_PATTERN.test(address)) {
      setError("Please enter your first name and a valid email address.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = await postJson<{ leadToken: string }>("/practice-freedom-scorecard/lead", {
        data: { event_id: newEventId(), first_name: name, email: address, marketing_consent: marketing, source },
        ...honeypot(),
      });
      setLeadToken(body.leadToken);
      trackFreedomAudit("audit_start", { run, source: sourceTag });
      setScreen("quiz");
      goTo(STAGE_STEP);
    } catch (err) {
      setError((err as Error).message && (err as Error).message !== "Request failed" ? (err as Error).message : "We could not save your details. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function next(e: FormEvent) {
    e.preventDefault();
    if (pick === null && step !== SUPPORT_STEP) {
      setError("Please select one option to continue.");
      return;
    }
    if (step === STAGE_STEP) {
      const value = pick as ScorecardStage;
      if (value !== stage) {
        setAnswers(Array(8).fill(null));
        setSupport("none");
        setCeoPriority(null);
      }
      setStage(value);
      trackFreedomAudit("stage_select", { run, stage: value, source: sourceTag });
      setError("");
      setStep(isCeoStage(value) ? CEO_STEP : 0);
      setPick(null);
      return;
    }
    if (step === CEO_STEP) {
      setCeoPriority(pick as CeoPriority);
      setError("");
      setStep(0);
      setPick(answers[0] === null ? null : String(answers[0]));
      return;
    }
    if (step === SUPPORT_STEP) {
      const chosen = (pick ?? "none") as SupportChoice;
      setSupport(chosen);
      await complete(chosen);
      return;
    }
    const updated = [...answers];
    updated[step] = Number(pick);
    setAnswers(updated);
    setError("");
    const following = step + 1;
    setStep(following);
    setPick(following === SUPPORT_STEP ? support : updated[following] === null ? null : String(updated[following]));
  }

  function back() {
    if (step === STAGE_STEP) {
      setScreen("entry");
      return;
    }
    if (step === CEO_STEP) return goTo(STAGE_STEP);
    if (step === 0) return goTo(stage && isCeoStage(stage) ? CEO_STEP : STAGE_STEP);
    goTo(step - 1);
  }

  async function complete(chosenSupport: SupportChoice) {
    if (!stage || !leadToken) return;
    const firstMissing = answers.findIndex((a) => a === null);
    if (firstMissing >= 0) return goTo(firstMissing);
    setBusy(true);
    setError("");
    try {
      const body = await postJson<{ resultsToken: string | null; emailSent: boolean }>("/practice-freedom-scorecard/complete", {
        data: {
          lead_token: leadToken,
          stage,
          ceo_priority: ceoPriority,
          answers,
          support: chosenSupport,
        },
        ...honeypot(),
      });
      const result: Saved = {
        firstName: firstName.trim(),
        stage,
        ceoPriority,
        path: isLaunchStage(stage) ? "launch_readiness" : "practice_freedom",
        answers: answers as number[],
        support: chosenSupport,
        emailSent: body.emailSent,
      };
      trackFreedomAudit("audit_complete", { run, stage, source: sourceTag });
      setSaved(result);
      setScreen("results");
      if (body.resultsToken) navigate(`${SCORECARD_RESULTS_PATH}/${body.resultsToken}`);
    } catch {
      setError("Your results could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function retake() {
    setRun((r) => r + 1);
    setSaved(null);
    setAnswers(Array(8).fill(null));
    setStage(null);
    setCeoPriority(null);
    setSupport("none");
    setStep(STAGE_STEP);
    setPick(null);
    setError("");
    // A retake is a new completion: starting again files a fresh lead row.
    setLeadToken(null);
    setScreen("entry");
    if (token) navigate(SCORECARD_PATH);
  }

  const seo = (
    <Seo
      title="Practice Freedom Scorecard | Boss Clinician"
      description="Discover what deserves your attention first — whether you’re preparing to launch, building your caseload or already running an established practice. Free scorecard with personalized next steps."
      canonicalPath={SCORECARD_PATH}
      noindex={!FREEDOM_AUDIT_PUBLISHED || Boolean(token)}
    />
  );

  return (
    <div className="bg-[#F7F4FA] text-[#0F1E3A]">
      {seo}
      <div className="mx-auto max-w-[1140px] px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        {screen === "entry" && (
          <Entry
            headingRef={headingRef}
            firstName={firstName}
            email={email}
            marketing={marketing}
            busy={busy}
            error={error}
            onFirstName={setFirstName}
            onEmail={setEmail}
            onMarketing={setMarketing}
            onSubmit={submitLead}
            honeypotField={honeypotField}
          />
        )}

        {screen === "quiz" && (
          <Quiz
            headingRef={headingRef}
            step={step}
            launch={launch}
            stage={stage}
            pick={pick}
            error={error}
            busy={busy}
            questions={questions}
            domains={domains}
            onPick={(v) => {
              setPick(v);
              setError("");
            }}
            onNext={next}
            onBack={back}
          />
        )}

        {screen === "loading" && (
          <p className="py-24 text-center text-[#5C457D]" role="status">
            Loading your results…
          </p>
        )}

        {screen === "missing" && (
          <Panel className="mx-auto max-w-xl p-8 text-center">
            <h1 ref={headingRef} tabIndex={-1} className="font-display text-3xl outline-none">
              We couldn’t find those results.
            </h1>
            <p className="mt-3 text-[#5C457D]">The link may be incomplete. You can take the Scorecard again in a few minutes.</p>
            <div className="mt-6">
              <Btn onClick={retake}>Start the Scorecard</Btn>
            </div>
          </Panel>
        )}

        {screen === "results" && saved && (
          <Results key={`r-${run}`} headingRef={headingRef} saved={saved} run={run} sourceTag={sourceTag} onRetake={retake} />
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-[22px] border border-[#D9CFE6] bg-white shadow-[0_18px_55px_#0F1E3A13]", className)}>{children}</div>;
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <div className="mb-3 text-[0.76rem] font-extrabold uppercase tracking-[0.18em] text-[#5C457D]">{children}</div>;
}

const BTN_BASE =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[10px] px-5 py-3 text-center text-base font-bold no-underline transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[#A78BC4] disabled:cursor-not-allowed disabled:opacity-50";
const BTN = {
  primary: "bg-[#0F1E3A] text-[#FFFFFF] hover:bg-[#5C457D]",
  secondary: "border border-[#A78BC4] bg-white text-[#5C457D] hover:bg-[#D9CFE6]",
  gold: "bg-[#C9A46A] text-[#0F1E3A] hover:bg-[#D9CFE6]",
} as const;

function Btn({
  kind = "primary",
  className,
  children,
  ...rest
}: { kind?: keyof typeof BTN; className?: string; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cn(BTN_BASE, BTN[kind], className)} {...rest}>
      {children}
    </button>
  );
}

function BtnLink({
  to,
  kind = "primary",
  className,
  external = false,
  onClick,
  children,
}: {
  to: string;
  kind?: keyof typeof BTN;
  className?: string;
  external?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  if (external)
    return (
      <a href={to} target="_blank" rel="noopener noreferrer" className={cn(BTN_BASE, BTN[kind], className)} onClick={onClick}>
        {children}
      </a>
    );
  return (
    <Link to={to} className={cn(BTN_BASE, BTN[kind], className)} onClick={onClick}>
      {children}
    </Link>
  );
}

function Entry(props: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  firstName: string;
  email: string;
  marketing: boolean;
  busy: boolean;
  error: string;
  onFirstName: (v: string) => void;
  onEmail: (v: string) => void;
  onMarketing: (v: boolean) => void;
  onSubmit: (e: FormEvent) => void;
  honeypotField: ReactNode;
}) {
  return (
    <Panel className="grid overflow-hidden lg:min-h-[540px] lg:grid-cols-[1.05fr_0.95fr]">
      <div className="flex flex-col justify-center bg-[linear-gradient(145deg,#D9CFE6_0%,#F7F4FA_84%)] p-6 sm:p-12">
        <Eyebrow>Free Practice Freedom Scorecard</Eyebrow>
        <h1
          ref={props.headingRef}
          tabIndex={-1}
          className="text-balance font-display text-[2.1rem] font-medium leading-[1.12] tracking-[-0.03em] outline-none sm:text-[3.2rem]"
        >
          You built your private practice for freedom. So why does taking <em className="not-italic text-[#5C457D]">Friday off</em> still feel like a financial
          decision?
        </h1>
        <p className="mt-5 max-w-[52ch] text-[1.08rem] text-[#5C457D]">
          Discover what deserves your attention first — whether you’re preparing to launch, building your caseload or already running an established practice.
        </p>
        <dl className="mt-7 flex flex-wrap gap-6 border-t border-[#A78BC4] pt-6">
          {[
            ["8", "Quick questions"],
            ["4", "Areas of your practice"],
            ["Yours", "Personalized next steps"],
          ].map(([big, small]) => (
            <div key={small}>
              <dt className="text-[1.6rem] font-bold tabular-nums text-[#0F1E3A]">{big}</dt>
              <dd className="text-[0.84rem] text-[#5C457D]">{small}</dd>
            </div>
          ))}
        </dl>
      </div>
      <form onSubmit={props.onSubmit} noValidate className="relative flex flex-col justify-center gap-4 p-6 sm:p-12">
        <div>
          <Eyebrow>Get started</Eyebrow>
          <h2 className="font-display text-[1.9rem] leading-tight">Discover your practice score.</h2>
          <p className="mt-2 text-[#5C457D]">Receive personalized results and next steps for your stage of private practice.</p>
        </div>
        <Field label="First name *" id="pfs-first">
          <input
            id="pfs-first"
            type="text"
            autoComplete="given-name"
            required
            maxLength={80}
            placeholder="First name"
            value={props.firstName}
            onChange={(e) => props.onFirstName(e.target.value)}
            className="w-full rounded-[10px] border border-[#A78BC4] bg-white px-3.5 py-3 text-[#0F1E3A]"
          />
        </Field>
        <Field label="Email address *" id="pfs-email">
          <input
            id="pfs-email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            placeholder="you@example.com"
            value={props.email}
            onChange={(e) => props.onEmail(e.target.value)}
            className="w-full rounded-[10px] border border-[#A78BC4] bg-white px-3.5 py-3 text-[#0F1E3A]"
          />
        </Field>
        <label className="flex items-start gap-2.5 text-[0.85rem] leading-[1.45] text-[#5C457D]">
          <input
            type="checkbox"
            checked={props.marketing}
            onChange={(e) => props.onMarketing(e.target.checked)}
            className="mt-1 h-[18px] w-[18px] shrink-0 accent-[#5C457D]"
          />
          <span>{SCORECARD_CONSENT_TEXT}</span>
        </label>
        {props.honeypotField}
        <button type="submit" disabled={props.busy} className={cn(BTN_BASE, BTN.primary, "w-full")}>
          {props.busy ? "Starting…" : "Start My Free Scorecard"} <span aria-hidden="true">→</span>
        </button>
        <p className="text-[0.84rem] text-[#5C457D]">
          Name and email are required to start. No payment or account required.{" "}
          <Link to={LINKS.privacy} className="text-[#5C457D] underline">
            Privacy policy
          </Link>
          .
        </p>
        <p role="status" className="min-h-[1em] text-[0.9rem] font-bold text-[#5C457D]">
          {props.error}
        </p>
      </form>
    </Panel>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.9rem] font-bold">
        {label}
      </label>
      {children}
    </div>
  );
}

function Quiz(props: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  step: Step;
  launch: boolean;
  stage: ScorecardStage | null;
  pick: string | null;
  error: string;
  busy: boolean;
  questions: typeof FREEDOM_QUESTIONS;
  domains: typeof FREEDOM_DOMAINS;
  onPick: (v: string) => void;
  onNext: (e: FormEvent) => void;
  onBack: () => void;
}) {
  const { step, launch } = props;
  let label: string;
  let count: string;
  let question: string;
  let help: string;
  let options: readonly (readonly [string, string])[];
  if (step === STAGE_STEP) {
    label = "Your practice stage";
    count = "Before we begin";
    question = "Where are you in private practice right now?";
    help = "We’ll use this to make sure the next step fits your business.";
    options = STAGES;
  } else if (step === CEO_STEP) {
    label = "Your next season";
    count = "Before we begin";
    question = "What is your biggest priority in this next season of business?";
    help = "Choose the decision that most closely reflects what you need now. This does not affect your score.";
    options = CEO_PRIORITIES;
  } else if (step === SUPPORT_STEP) {
    label = "Your support preference";
    count = "Optional";
    question = "What would make the biggest difference in your practice right now?";
    help = "This helps match you to a resource. It does not affect your score.";
    options = launch ? LAUNCH_SUPPORT : FREEDOM_SUPPORT;
  } else {
    const q = props.questions[step];
    label = props.domains[q.domain].name;
    count = `Question ${step + 1} of 8`;
    question = q.q;
    help = launch ? "Choose the answer that best reflects your preparation so far." : "Choose the answer that best reflects your current practice.";
    options = q.opts.map((o, i) => [String(i), o] as const);
  }
  const pct = step < 0 ? 0 : step === SUPPORT_STEP ? 100 : ((step + 1) / 8) * 100;
  return (
    <Panel className="mx-auto my-6 max-w-[760px] p-6 sm:p-12">
      <div className="mb-3 flex justify-between gap-2.5 text-[0.84rem] font-bold uppercase text-[#5C457D]">
        <span>{label}</span>
        <span className="normal-case">{count}</span>
      </div>
      <div
        className="mb-8 h-[7px] w-full overflow-hidden rounded-full bg-[#D9CFE6]"
        role="progressbar"
        aria-label="Assessment progress"
        aria-valuemin={0}
        aria-valuemax={8}
        aria-valuenow={step < 0 ? 0 : step === SUPPORT_STEP ? 8 : step + 1}
      >
        <span className="block h-full bg-[#5C457D] transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
      <h2 ref={props.headingRef} tabIndex={-1} className="text-balance font-display text-[1.65rem] leading-tight outline-none sm:text-[2.2rem]">
        {question}
      </h2>
      <p className="mt-3 text-[#5C457D]">{help}</p>
      <form onSubmit={props.onNext}>
        <fieldset className="my-6 grid gap-3">
          <legend className="sr-only">{question}</legend>
          {options.map(([value, text]) => (
            <label
              key={value}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-xl border border-[#A78BC4] bg-white p-4 hover:bg-[#F7F4FA]",
                props.pick === value && "border-[#5C457D] bg-[#D9CFE6] shadow-[0_0_0_1px_#5C457D] hover:bg-[#D9CFE6]",
              )}
            >
              <input
                type="radio"
                name="pfs-answer"
                value={value}
                checked={props.pick === value}
                onChange={() => props.onPick(value)}
                className="h-[18px] w-[18px] shrink-0 accent-[#5C457D]"
              />
              <span className="font-medium">{text}</span>
            </label>
          ))}
        </fieldset>
        <p role="status" className="min-h-[1em] text-[0.9rem] font-bold text-[#5C457D]">
          {props.error}
        </p>
        <div className="mt-6 flex justify-between gap-2.5">
          <Btn kind="secondary" onClick={props.onBack}>
            ← Back
          </Btn>
          <button type="submit" disabled={props.busy} className={cn(BTN_BASE, BTN.primary, "min-w-[150px]")}>
            {props.busy ? "Saving…" : step === SUPPORT_STEP ? "Reveal My Score →" : "Continue →"}
          </button>
        </div>
      </form>
    </Panel>
  );
}

/* ----------------------------------------------------------------- results */

function Results({
  headingRef,
  saved,
  run,
  sourceTag,
  onRetake,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  saved: Saved;
  run: number;
  sourceTag: string;
  onRetake: () => void;
}) {
  const result = useMemo(() => scoreScorecard(saved.path, saved.answers), [saved]) as ScorecardResult;
  const [priority, setPriority] = useState<number | null>(null);
  const [support, setSupport] = useState<SupportChoice>(saved.support);
  const launch = saved.path === "launch_readiness";
  const journey = journeyFor(saved.stage, saved.ceoPriority);
  const board = journey === "boardroom_application";
  const domains = domainsFor(saved.path);
  const focus = focusFor(result, priority);
  const product = productFor(support, saved.path);
  const card = product ? PRODUCT_CARDS[support] : null;
  const name = saved.firstName;
  const track = (offer: string) => trackFreedomAudit("offer_click", { run, stage: saved.stage, source: sourceTag, offer });

  useEffect(() => {
    trackFreedomAudit("results_view", { run, stage: saved.stage, source: sourceTag, offer: journey });
  }, [run, saved.stage, sourceTag, journey]);

  const delivery = saved.emailSent ? "Your results have been emailed." : "Your results are ready. Email delivery is not yet confirmed.";
  const multiple = !launch && focus === FREEDOM_MULTIPLE;
  const loungeBridge = board
    ? "Not ready for the Boardroom? The Lounge offers ongoing strategy and support to strengthen the practice you already built."
    : result.strong
      ? "Protect what already works and get ongoing support as your goals evolve."
      : `You know where to start. Get support working through ${multiple ? "the decisions your results highlighted." : `${focus.name.toLowerCase()}.`}`;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Eyebrow>{launch ? "Your Practice Launch Readiness Scorecard" : "Your Practice Freedom Scorecard"}</Eyebrow>
          <h1 ref={headingRef} tabIndex={-1} className="font-display text-[2rem] font-medium leading-tight outline-none sm:text-[3rem]">
            {launch ? `${name}, here is your launch readiness score.` : `${name}, here are your results.`}
          </h1>
        </div>
        <Btn kind="secondary" onClick={onRetake} className="self-start sm:self-auto">
          {launch ? "Retake assessment" : "Retake scorecard"}
        </Btn>
      </div>

      {!launch && (
        <div className="mb-6 grid items-center gap-4 rounded-[17px] bg-[#0F1E3A] p-6 text-[#FFFFFF] sm:grid-cols-[1fr_auto] sm:px-7">
          <div>
            <h2 className="font-display text-[1.42rem]">{board ? "Your next season is about leading the business." : "Build a practice that works for your life."}</h2>
            <p className="mt-2 text-[0.91rem] text-[#D9CFE6]">
              {board
                ? "Explore executive-level strategy and leadership support inside the application-only Boardroom."
                : "Get ongoing strategy, tools and support inside the Boss Clinician Lounge."}
            </p>
          </div>
          <BtnLink to={board ? LINKS.boardroom : LINKS.lounge} kind="gold" className="w-full sm:w-auto" onClick={() => track(board ? "boardroom" : "lounge")}>
            {board ? "Apply for the Boardroom →" : "Explore the Lounge →"}
          </BtnLink>
        </div>
      )}

      <Panel className="grid items-center gap-8 p-6 sm:p-9 md:grid-cols-[0.9fr_1.1fr]">
        <div className="text-center">
          <Eyebrow>{launch ? "Your launch readiness score" : "Your score"}</Eyebrow>
          <div
            className="relative mx-auto mb-3.5 grid h-[180px] w-[180px] place-items-center rounded-full shadow-[0_8px_24px_#0F1E3A10] sm:h-[210px] sm:w-[210px]"
            style={{ background: `conic-gradient(#5C457D ${(result.total / 32) * 100}%, #D9CFE6 0)` }}
            role="img"
            aria-label={`${result.total} out of 32`}
          >
            <div className="absolute inset-4 rounded-full bg-white" />
            <div className="relative">
              <b className="block text-[3.2rem] font-bold leading-[1.15] tabular-nums sm:text-[3.8rem]">{result.total}</b>
              <small className="tracking-[0.09em] text-[#5C457D]">OUT OF 32</small>
            </div>
          </div>
          <div className="font-bold text-[#5C457D]">
            {launch
              ? result.strong
                ? "Foundation prepared — verify next steps"
                : "Areas to build and refine"
              : result.strong
                ? "Strong foundation"
                : "One or more areas to explore"}
          </div>
          <p className="mt-2 text-[0.84rem] text-[#5C457D]">{delivery}</p>
        </div>
        <div>
          <h3 className="font-display text-[1.45rem]">{launch ? "Your launch foundation" : "Your practice at a glance"}</h3>
          <p className="mb-4 mt-1 text-[0.84rem] text-[#5C457D]">
            {launch ? "Four areas to help you decide what to work on next." : "Four areas that help you explore what deserves your attention."}
          </p>
          <div className="grid gap-4">
            {domains.map((d, i) => (
              <div key={d.name}>
                <div className="flex justify-between gap-2.5 text-[0.93rem] font-bold">
                  <span>{d.name}</span>
                  <span className="tabular-nums">{result.scores[i]}/8</span>
                </div>
                <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[#D9CFE6]">
                  <span
                    className={cn("block h-full rounded-full", result.ties.includes(i) && !result.strong ? "bg-[#C9A46A]" : "bg-[#5C457D]")}
                    style={{ width: `${(result.scores[i] / 8) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          {result.uncertain && (
            <p className="mt-4 rounded-[10px] border border-[#A78BC4] bg-[#F7F4FA] px-4 py-3 text-[0.85rem] text-[#5C457D]">
              An “I don’t know” answer was scored as 2 to flag an information gap, not to establish a business problem.
            </p>
          )}
          <p className="mt-4 text-[0.84rem] text-[#5C457D]">
            {launch
              ? "This is a reflection of your answers, not a validated assessment or confirmation that you can legally or financially launch."
              : "This is a reflection of your answers, not a validated assessment, diagnosis or financial review."}
          </p>
        </div>
      </Panel>

      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <Panel className="bg-[#F7F4FA] p-6 shadow-none sm:p-7">
          <Eyebrow>Your priority</Eyebrow>
          <h2 className="font-display text-[1.65rem] leading-tight sm:text-[2rem]">{focus.headline}</h2>
          {multiple ? (
            result.ties.map((i) => (
              <p key={i} className="mt-3">
                {FREEDOM_DOMAINS[i].name}: {FREEDOM_DOMAINS[i].body}
              </p>
            ))
          ) : (
            <p className="mt-3">{focus.body}</p>
          )}
          {result.ties.length > 1 && !result.strong && (
            <div className="mt-4">
              <label htmlFor="pfs-tie" className="text-[0.9rem] font-bold">
                Choose one area to focus on first
              </label>
              <select
                id="pfs-tie"
                value={priority === null ? "" : String(priority)}
                onChange={(e) => setPriority(e.target.value === "" ? null : Number(e.target.value))}
                className="mt-2 w-full rounded-[10px] border border-[#A78BC4] bg-white px-3.5 py-3"
              >
                <option value="">Choose an area</option>
                {result.ties.map((i) => (
                  <option key={i} value={i}>
                    {domains[i].name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Panel>
        <Panel className="p-6 sm:p-7">
          <Eyebrow>Your next moves</Eyebrow>
          <h2 className="font-display text-[1.65rem] leading-tight sm:text-[2rem]">{launch ? "Start with these three steps." : "Start with these three decisions."}</h2>
          <ol className="mb-0 mt-3 list-decimal pl-6">
            {focus.actions.map((a) => (
              <li key={a} className="my-2.5">
                {a}
              </li>
            ))}
          </ol>
        </Panel>
      </div>

      {/* Program recommendation: by route, never by score. */}
      <section className="mt-9">
        <div className="mb-4">
          <h2 className="font-display text-[1.65rem] sm:text-[2.4rem]">
            {launch ? "Build your practice with the right support." : board ? "Your next level of support" : "Make your next move with support."}
          </h2>
          <p className="mt-2 text-[#5C457D]">
            {launch
              ? "A comprehensive program or a focused one-time resource for your next step."
              : board
                ? "Explore the Boardroom first, or choose a lower-commitment option that fits your current needs."
                : "Choose ongoing guidance or a focused, one-time resource based on the support you selected."}
          </p>
        </div>

        {board && (
          <Panel className="mb-5 grid overflow-hidden border-[#C9A46A] md:grid-cols-[1.15fr_1fr]">
            <figure className="m-0 flex min-w-0 flex-col justify-center bg-[#0F1E3A]">
              <img
                src="/images/scorecard/boardroom.webp"
                width={1600}
                height={900}
                loading="lazy"
                alt="The Boardroom executive strategy notebook, CEO Dashboard and Executive Strategy Agenda in the Boss Clinician navy, royal purple, lavender and gold brand palette"
                className="block h-auto w-full object-contain"
              />
              <figcaption className="px-3.5 pb-3 pt-2 text-center text-[0.74rem] text-[#D9CFE6]">Illustrative product preview</figcaption>
            </figure>
            <div className="flex flex-col gap-3 p-6 sm:p-7">
              <Tag>Your recommended program · Application only</Tag>
              <h2 className="font-display text-[2.25rem]">The Boardroom</h2>
              <p>
                {saved.ceoPriority === "team"
                  ? "You’re preparing to hire or lead a growing team. Explore a private mastermind designed for decisions about people, money, systems and responsible growth."
                  : "Your priority is executive-level decision-making. Explore a private mastermind for strengthening leadership, profitability and the business behind your practice."}
              </p>
              <ul className="list-disc pl-5 text-[0.95rem]">
                <li>Executive-level business strategy</li>
                <li>Leadership, team development and systems</li>
                <li>CEO decision-making and accountability</li>
              </ul>
              <BtnLink to={LINKS.boardroom} className="mt-auto" onClick={() => track("boardroom")}>
                Apply for the Boardroom →
              </BtnLink>
              <p className="text-[0.84rem] text-[#5C457D]">
                Your results suggest a possible fit, not an acceptance. Applications are reviewed before an invitation to join. No sales call required.
              </p>
            </div>
          </Panel>
        )}

        <div className={cn("grid gap-5", card && "md:grid-cols-2")}>
          {launch ? (
            <Panel className="flex flex-col overflow-hidden border-[#A78BC4]">
              <div className="grid min-h-[250px] content-center gap-2.5 border-b border-[#D9CFE6] bg-[linear-gradient(130deg,#D9CFE6,#F7F4FA)] p-7">
                <div className="text-[0.68rem] font-extrabold tracking-[0.24em]">BOSS CLINICIAN</div>
                <h3 className="font-display text-[2.5rem] text-[#5C457D]">The Club</h3>
                <p>Build your private practice with intention.</p>
              </div>
              <div className="flex flex-1 flex-col gap-3 p-6">
                <Tag>Your recommended program</Tag>
                <h2 className="font-display text-[1.9rem]">The Boss Clinician Club</h2>
                <p>Get a step-by-step foundation for starting a private practice and building your caseload.</p>
                <ul className="list-disc pl-5 text-[0.95rem]">
                  <li>The Boss Move curriculum</li>
                  <li>Business-building tools and resources</li>
                  <li>Support for your practice-building journey</li>
                </ul>
                <BtnLink to={LINKS.club} className="mt-auto" onClick={() => track("club")}>
                  Explore the Club →
                </BtnLink>
                <p className="text-[0.84rem] text-[#5C457D]">Review current enrollment options before purchasing.</p>
              </div>
            </Panel>
          ) : (
            <Panel className="flex flex-col overflow-hidden border-[#A78BC4]">
              <img
                src="/images/scorecard/lounge.webp"
                width={1000}
                height={533}
                loading="lazy"
                alt="The Boss Clinician Lounge shown on desktop, laptop and tablet"
                className="aspect-[1.78] w-full border-b border-[#D9CFE6] bg-[#F7F4FA] object-contain"
              />
              <div className="flex flex-1 flex-col gap-3 p-6">
                <Tag>{board ? "Alternative · Ongoing strategy & support" : "Ongoing strategy & support"}</Tag>
                <h2 className="font-display text-[1.9rem]">The Boss Clinician Lounge</h2>
                <p>{loungeBridge}</p>
                <ul className="list-disc pl-5 text-[0.95rem]">
                  <li>Practice Elevation signature curriculum and dashboard</li>
                  <li>Monthly 90-minute live Strategy Sessions</li>
                  <li>Templates, trackers, private community and Replay Vault</li>
                  <li>Guided business plan and implementation support</li>
                </ul>
                <BtnLink to={LINKS.lounge} className="mt-auto" onClick={() => track("lounge")}>
                  View Current Membership Options →
                </BtnLink>
                <p className="text-[0.84rem] text-[#5C457D]">Monthly plans have a six-month minimum; review current plans and terms on the membership page.</p>
              </div>
            </Panel>
          )}

          {product && card && (
            <Panel className="flex flex-col overflow-hidden">
              <img
                src={card.image}
                alt={card.alt}
                loading="lazy"
                className="aspect-[1.78] w-full border-b border-[#D9CFE6] bg-[#F7F4FA] object-contain"
              />
              <div className="flex flex-1 flex-col gap-3 p-6">
                <Tag>One-time resource</Tag>
                <h2 className="font-display text-[1.9rem]">{product.title}</h2>
                <p>{card.description}</p>
                <ul className="list-disc pl-5 text-[0.95rem]">
                  {card.benefits.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
                <div className="text-[1.9rem] font-bold tabular-nums">{card.price}</div>
                <p className="text-[0.84rem] text-[#5C457D]">{PRODUCT_NOTE}</p>
                <BtnLink to={siteHref(product.url)} className="mt-auto" onClick={() => track(support)}>
                  Explore {product.title} →
                </BtnLink>
              </div>
            </Panel>
          )}
        </div>

        <div className="mt-4 rounded-[10px] border border-[#A78BC4] bg-[#F7F4FA] px-4 py-3 text-[0.85rem] text-[#5C457D]">
          <label htmlFor="pfs-support" className="font-bold text-[#0F1E3A]">
            {launch ? "Explore a different priority" : "Want to explore a different priority?"}
          </label>
          <select
            id="pfs-support"
            value={support}
            onChange={(e) => setSupport(e.target.value as SupportChoice)}
            className="mt-2 w-full rounded-[10px] border border-[#A78BC4] bg-white px-3.5 py-3 text-[#0F1E3A]"
          >
            {(launch ? LAUNCH_SUPPORT : FREEDOM_SUPPORT).map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
          <p className="mt-2">
            {launch
              ? "Changing your support preference does not change your score."
              : "The recommended resource changes with your selection. Your original score does not change."}
          </p>
        </div>
      </section>

      {!launch && (
        <section className="mt-9 rounded-[22px] bg-[#0F1E3A] p-7 text-[#FFFFFF] sm:p-10" aria-labelledby="pfs-ready">
          <h2 id="pfs-ready" className="font-display text-[1.65rem] leading-tight sm:text-[2.2rem]">
            Ready to work on what your results revealed?
          </h2>
          <p className="mt-3 max-w-[62ch] text-[#D9CFE6]">
            Whether you’re ready for ongoing guidance or prefer to tackle one area of your practice at a time, there’s support available for where you are right
            now.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <BtnLink to={LINKS.lounge} kind="gold" onClick={() => track("lounge_ready")}>
              Explore the Boss Clinician Lounge
            </BtnLink>
            {/* A plain link so the browser lands on the #practice-support anchor. */}
            <a href={RESOURCE_HUB_SUPPORT_HREF} className={cn(BTN_BASE, BTN.secondary)} onClick={() => track("resource_hub")}>
              Find Resources for My Practice
            </a>
          </div>
        </section>
      )}

      <Panel className="mt-9 grid items-center gap-6 p-6 sm:p-7 md:grid-cols-2">
        <div className="grid min-h-[200px] content-center gap-2.5 rounded-[13px] border border-[#A78BC4] bg-[linear-gradient(130deg,#D9CFE6,#F7F4FA)] p-6">
          <div className="text-[0.68rem] font-extrabold tracking-[0.24em]">BOSS CLINICIAN</div>
          <small>PREPARED FOR {name.toUpperCase()}</small>
          <h3 className="font-display text-[1.8rem] text-[#5C457D]">{launch ? "Your Practice Launch Readiness Plan" : "Your Personalized Practice Freedom Plan"}</h3>
          <span className="text-[0.84rem] text-[#5C457D]">Your score · Focus area · Three next moves</span>
        </div>
        <div>
          <h2 className="font-display text-[1.65rem] sm:text-[2.2rem]">Take your results with you.</h2>
          <p className="mt-2">
            {launch
              ? "Save your personalized launch plan and use it to choose your next steps."
              : "Your personalized plan includes your score, priority and actions. Your complimentary workbook is a separate resource."}
          </p>
          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
            <Btn onClick={() => typeof window !== "undefined" && window.print()}>Print / Save plan as PDF</Btn>
            {!launch && (
              <BtnLink to={LINKS.workbook} kind="secondary" external onClick={() => track("workbook")}>
                Practice Freedom Workbook
              </BtnLink>
            )}
          </div>
          {!launch && <p className="mt-3 text-[0.84rem] text-[#5C457D]">The complimentary workbook opens in a new tab. Download a copy for your own use.</p>}
        </div>
      </Panel>

      <PrintPlan saved={saved} result={result} focusHeadline={focus.headline} focusBody={focus.body} actions={focus.actions} productTitle={product?.title ?? ""} board={board} />
    </>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return <span className="w-fit rounded-full bg-[#C9A46A] px-3 py-1 text-[0.76rem] font-bold uppercase text-[#0F1E3A]">{children}</span>;
}

/** The printable plan: only this prints (the rest of the page and site chrome are hidden in print). */
function PrintPlan(props: {
  saved: Saved;
  result: ScorecardResult;
  focusHeadline: string;
  focusBody: string;
  actions: readonly string[];
  productTitle: string;
  board: boolean;
}) {
  const { saved, result } = props;
  const launch = saved.path === "launch_readiness";
  const domains = domainsFor(saved.path);
  return (
    <>
      <style>{`@media print{body *{visibility:hidden!important}#pfs-print,#pfs-print *{visibility:visible!important}#pfs-print{display:block!important;position:absolute;left:0;top:0;width:100%;padding:0.6in;color:#0F1E3A;font-family:Arial,sans-serif;font-size:11pt}}`}</style>
      <section id="pfs-print" className="hidden" aria-hidden="true">
        <p>BOSS CLINICIAN</p>
        <h1 style={{ fontSize: "25pt" }}>{launch ? "Your Practice Launch Readiness Plan" : "Your Personalized Practice Freedom Plan"}</h1>
        <p>Prepared for {saved.firstName}</p>
        <h2 style={{ fontSize: "18pt", marginTop: "19pt" }}>
          {launch ? "Your score" : "Your Practice Freedom Score"}: {result.total}/32
        </h2>
        {domains.map((d, i) => (
          <p key={d.name}>
            {d.name}: {result.scores[i]}/8
          </p>
        ))}
        <h2 style={{ fontSize: "18pt", marginTop: "19pt" }}>{props.focusHeadline}</h2>
        <p>{props.focusBody}</p>
        {!launch && result.ties.length > 1 && result.ties.map((i) => <p key={i}>{FREEDOM_DOMAINS[i].name + ": " + FREEDOM_DOMAINS[i].body}</p>)}
        <h2 style={{ fontSize: "18pt", marginTop: "19pt" }}>Your three next moves</h2>
        <ol>
          {props.actions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ol>
        {result.uncertain && <p>An “I don’t know” response flags an information gap.</p>}
        {props.productTitle && <p>{launch ? "Suggested resource" : "Recommended standalone resource"}: {props.productTitle}</p>}
        <p>
          {launch
            ? "Explore the Boss Clinician Club — www.bossclinician.com/club"
            : props.board
              ? "Potential fit: The Boardroom (application required) — www.bossclinician.com/boardroom. Alternative: The Boss Clinician Lounge — www.bossclinician.com/lounge"
              : "Ongoing support: The Boss Clinician Lounge — www.bossclinician.com/lounge"}
        </p>
        <p>
          {launch
            ? "This is a self-reported reflection, not a validated assessment or confirmation of readiness to launch."
            : "This is a self-reported reflection, not a validated assessment, diagnosis or financial review."}
        </p>
      </section>
    </>
  );
}
