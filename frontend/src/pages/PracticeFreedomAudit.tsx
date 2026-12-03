import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Link, useNavigate } from "react-router";
import { motion, useReducedMotion } from "motion/react";
import { Seo } from "@/components/Seo";
import { useHoneypot, type HoneypotPayload } from "@/components/forms/useHoneypot";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { LuxeInput } from "@/components/luxe/LuxeField";
import { Section } from "@/components/luxe/Section";
import { API_BASE } from "@/lib/api";
import { cn } from "@/lib/cn";
import { contactPage } from "@/content/site";
import { trackFreedomAudit } from "@/lib/freedomAuditAnalytics";
import {
  FREEDOM_AUDIT as A,
  FREEDOM_AUDIT_CATEGORIES,
  FREEDOM_AUDIT_PATH,
  FREEDOM_AUDIT_PUBLISHED,
  FREEDOM_AUDIT_QUESTIONS,
  FREEDOM_MASTERCLASS_PATH,
  PRACTICE_PREP_PATH,
  UNKNOWN_ANSWER,
  UNKNOWN_LABEL,
  joinNames,
  scoreFreedomAudit,
  supportLink,
  type FreedomAnswer,
  type FreedomAuditResult,
  type FreedomCategoryKey,
  type FreedomStage,
  type FreedomSupportChoice,
} from "@/content/practiceFreedomAudit";
import {
  AnswerButton,
  Arrow,
  EMAIL_PATTERN,
  FormError,
  QuizProgress,
  scrollToEl,
  useAlive,
  useFocusOnChange,
  useSwap,
} from "./kajabi/quizzes/shared";

/**
 * /practice-freedom-audit (sheet row 264): the interactive Practice Freedom
 * Audit, from Yvette's developer guide (content/practiceFreedomAudit.ts).
 *
 * Stage first (preparing to launch goes to the free Practice Prep Training),
 * then eight questions one at a time with Back/Next and progress. Results are
 * scored in the browser and shown at once: no email, no purchase. The free
 * Freedom Masterclass is the one primary call to action; "which support would
 * help most" and "email me a copy" are optional and separate. Emailing sends
 * the answers, never a score; the server scores them again.
 *
 * Indexable since FREEDOM_AUDIT_PUBLISHED (2 Dec 2026); linked from the Resource Hub.
 */

const TOTAL = FREEDOM_AUDIT_QUESTIONS.length;
type Step = "stage" | "quiz" | "results";

function emptyAnswers(): (FreedomAnswer | null)[] {
  return new Array<FreedomAnswer | null>(TOTAL).fill(null);
}

function newEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `fa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** utm_* and nothing else from the landing URL; no personal data travels in query strings. */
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

export default function PracticeFreedomAudit() {
  const reduce = useReducedMotion();
  const navigate = useNavigate();
  const { arm, focusOnMount } = useFocusOnChange();
  const topRef = useRef<HTMLDivElement>(null);
  const [honeypot, honeypotField] = useHoneypot();

  const [step, setStep] = useState<Step>("stage");
  const [stage, setStage] = useState<FreedomStage | null>(null);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [answers, setAnswers] = useState<(FreedomAnswer | null)[]>(emptyAnswers);
  const [chooseFirst, setChooseFirst] = useState(false);
  const [run, setRun] = useState(0);
  const [priority, setPriority] = useState<FreedomCategoryKey | null>(null);
  const [support, setSupport] = useState<FreedomSupportChoice | null>(null);
  const [source, setSource] = useState<Record<string, string>>({});
  const swap = useSwap(direction);

  useEffect(() => setSource(readSource()), []);
  const sourceTag = source.utm_source ?? "direct";

  const item = FREEDOM_AUDIT_QUESTIONS[index];
  const picked = answers[index];
  const isLast = index === TOTAL - 1;
  const result = useMemo(() => (step === "results" ? scoreFreedomAudit(answers) : null), [step, answers]);

  useEffect(() => {
    if (result) trackFreedomAudit("results_view", { run, stage: stage ?? "", source: sourceTag });
  }, [result, run, stage, sourceTag]);

  function show(next: Step, nextIndex: number, dir: 1 | -1) {
    arm();
    setDirection(dir);
    setChooseFirst(false);
    setStep(next);
    setIndex(nextIndex);
    scrollToEl(topRef.current, reduce);
  }

  function startAudit() {
    if (!stage) {
      setChooseFirst(true);
      return;
    }
    if (stage === "launch") {
      navigate(PRACTICE_PREP_PATH);
      return;
    }
    trackFreedomAudit("audit_start", { run, stage, source: sourceTag });
    show("quiz", 0, 1);
  }

  function choose(value: FreedomAnswer) {
    setChooseFirst(false);
    setAnswers((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  }

  function handleNext() {
    if (picked === null) {
      setChooseFirst(true);
      return;
    }
    if (isLast) {
      if (!scoreFreedomAudit(answers)) {
        // Unreachable through the page; a missing answer is never scored.
        const firstMissing = answers.findIndex((a) => a === null);
        show("quiz", Math.max(0, firstMissing), -1);
        return;
      }
      trackFreedomAudit("audit_complete", { run, stage: stage ?? "", source: sourceTag });
      show("results", index, 1);
    } else show("quiz", index + 1, 1);
  }

  function reset() {
    setAnswers(emptyAnswers());
    setPriority(null);
    setSupport(null);
    setStage(null);
    setRun((r) => r + 1);
    show("stage", 0, -1);
  }

  const category = item ? FREEDOM_AUDIT_CATEGORIES[Math.floor(index / 2)] : null;

  return (
    <>
      <Seo title={A.seoTitle} description={A.seoDescription} canonicalPath={FREEDOM_AUDIT_PATH} noindex={!FREEDOM_AUDIT_PUBLISHED} />
      <Section
        surface="deep"
        space="md"
        aurora="violet"
        auroraIntensity={0.55}
        seam={false}
        aria-label={A.title}
        containerClassName="max-w-[46rem]"
      >
        <header className="mx-auto max-w-2xl text-center">
          <h1 className="text-balance font-display text-[2.1rem] font-medium leading-[1.1] text-white sm:text-[2.9rem]">
            {A.title}
          </h1>
          <p className="copy-luxe mx-auto mt-4 max-w-[52ch] text-pretty">{A.sub}</p>
          <p className="mt-3 text-sm text-orchid">Free interactive audit. See your results immediately on this page.</p>
        </header>

        <div ref={topRef} className="mt-9">
          {step === "stage" && (
            <motion.div key={`stage-${run}`} {...swap}>
              <GlassCard accent="gold" interactive={false} spotlight={false} className="p-5 sm:p-9">
                <h2
                  id="freedom-stage"
                  ref={focusOnMount}
                  tabIndex={-1}
                  className="text-balance font-display text-[1.45rem] font-medium leading-tight text-white outline-none sm:text-[1.75rem]"
                >
                  {A.stage.heading}
                </h2>
                <div role="group" aria-labelledby="freedom-stage" className="mt-6 flex flex-col gap-2.5">
                  {A.stage.options.map((option) => (
                    <AnswerButton
                      key={option.value}
                      on={stage === option.value}
                      onClick={() => {
                        setChooseFirst(false);
                        setStage(option.value);
                      }}
                    >
                      {option.label}
                    </AnswerButton>
                  ))}
                </div>
                {stage === "launch" && (
                  <p role="status" className="copy-luxe mt-5 text-pretty">
                    {A.stage.launchNote}
                  </p>
                )}
                {chooseFirst && (
                  <div className="mt-4">
                    <FormError>{A.quiz.chooseFirst}</FormError>
                  </div>
                )}
                <div className="mt-7 flex justify-end">
                  <LuxeButton variant="foil" size="sm" onClick={startAudit} className="min-h-[44px]">
                    {stage === "launch" ? A.stage.launchCta : A.stage.start}
                    <Arrow />
                  </LuxeButton>
                </div>
              </GlassCard>
            </motion.div>
          )}

          {step === "quiz" && item && category && (
            <>
              <QuizProgress
                label={category.title}
                right={`Question ${index + 1} of ${TOTAL}`}
                pct={Math.round(((index + 1) / TOTAL) * 100)}
              />
              <motion.div key={`q${index}-${run}`} {...swap} className="mt-7">
                <GlassCard accent="gold" interactive={false} spotlight={false} className="p-5 sm:p-9">
                  <p
                    id="freedom-question"
                    ref={focusOnMount}
                    tabIndex={-1}
                    className="text-pretty text-[1.15rem] font-bold leading-[1.4] text-white outline-none sm:text-[1.3rem]"
                  >
                    {item.text}
                  </p>
                  <div role="group" aria-label={A.quiz.group} aria-describedby="freedom-question" className="mt-6 flex flex-col gap-2.5">
                    {item.answers.map((label, i) => (
                      <AnswerButton key={label} on={picked === i + 1} onClick={() => choose((i + 1) as FreedomAnswer)}>
                        {label}
                      </AnswerButton>
                    ))}
                    {item.allowsUnknown && (
                      <AnswerButton on={picked === UNKNOWN_ANSWER} onClick={() => choose(UNKNOWN_ANSWER)}>
                        {UNKNOWN_LABEL}
                      </AnswerButton>
                    )}
                  </div>
                  {chooseFirst && (
                    <div className="mt-4">
                      <FormError>{A.quiz.chooseFirst}</FormError>
                    </div>
                  )}
                  <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
                    <LuxeButton
                      variant="outline"
                      size="sm"
                      onClick={() => (index === 0 ? show("stage", 0, -1) : show("quiz", index - 1, -1))}
                      className="min-h-[44px]"
                    >
                      <Arrow back />
                      {A.quiz.back}
                    </LuxeButton>
                    <LuxeButton variant="foil" size="sm" onClick={handleNext} className="min-h-[44px]">
                      {isLast ? A.quiz.finish : A.quiz.next}
                      <Arrow />
                    </LuxeButton>
                  </div>
                </GlassCard>
              </motion.div>
            </>
          )}

          {result && stage && stage !== "launch" && (
            <motion.div key={`result-${run}`} {...swap} className="flex flex-col gap-5">
              <ResultCard result={result} priority={priority} onPriority={setPriority} focusRef={focusOnMount} />
              <MasterclassCard onClick={() => trackFreedomAudit("masterclass_click", { run, stage, source: sourceTag })} />
              <SupportCard
                stage={stage}
                choice={support}
                onChoice={setSupport}
                onOfferClick={(offer) => trackFreedomAudit("offer_click", { run, stage, source: sourceTag, offer })}
                onMasterclassClick={() => trackFreedomAudit("masterclass_click", { run, stage, source: sourceTag })}
              />
              <EmailCard
                key={`email-${run}`}
                answers={answers as FreedomAnswer[]}
                stage={stage}
                priority={priority}
                support={support}
                source={source}
                honeypot={honeypot}
                honeypotField={honeypotField}
              />
              <div className="flex justify-center">
                <LuxeButton variant="quiet" onClick={reset} className="min-h-[44px]">
                  {A.results.retake}
                </LuxeButton>
              </div>
            </motion.div>
          )}
        </div>
      </Section>
    </>
  );
}

function ResultCard({
  result,
  priority,
  onPriority,
  focusRef,
}: {
  result: FreedomAuditResult;
  priority: FreedomCategoryKey | null;
  onPriority: (key: FreedomCategoryKey) => void;
  focusRef: (el: HTMLElement | null) => void;
}) {
  const minima = result.minima.map((i) => FREEDOM_AUDIT_CATEGORIES[i]);
  const tied = !result.aligned && minima.length > 1;
  return (
    <GlassCard accent="gold" interactive={false} spotlight={false} className="p-6 sm:p-9">
      <h2
        ref={focusRef}
        tabIndex={-1}
        className="text-balance font-display text-[1.6rem] font-medium leading-tight text-white outline-none sm:text-[1.95rem]"
      >
        {A.results.heading}
      </h2>

      <ul className="mt-6 list-none" aria-label="Scores by area">
        {FREEDOM_AUDIT_CATEGORIES.map((c, i) => {
          const low = !result.aligned && result.minima.includes(i);
          return (
            <li key={c.key} className="flex items-center gap-4 border-b border-white/10 py-3.5">
              <div className="min-w-0 flex-1">
                <p className={cn("font-bold", low ? "text-gold" : "text-white")}>{c.title}</p>
                <div aria-hidden className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={cn("h-full rounded-full", low ? "bg-gold-foil" : "bg-white/45")}
                    style={{ width: `${(result.scores[i] / 8) * 100}%` }}
                  />
                </div>
              </div>
              <p className="w-12 shrink-0 text-right font-bold tabular-nums text-white">{result.scores[i]}/8</p>
            </li>
          );
        })}
        <li className="flex items-center justify-between gap-4 py-3.5">
          <p className="font-bold text-white">{A.results.totalLabel}</p>
          <p className="font-bold tabular-nums text-white">
            <span className="text-[1.6rem] leading-none">{result.total}</span>/32
          </p>
        </li>
      </ul>

      {result.aligned ? (
        <p className="copy-luxe mt-6 text-pretty text-white/90">{A.results.aligned}</p>
      ) : (
        <>
          <p className="copy-luxe mt-6 text-pretty text-white/90">
            {A.results.introLead} <strong className="font-bold text-white">{joinNames(minima.map((m) => m.title))}</strong>{" "}
            {A.results.introTail}
            {tied ? ` ${A.results.introTie}` : ""}
          </p>
          <div className="mt-5 flex flex-col gap-4">
            {minima.map((m) => (
              <div key={m.key} className="rounded-2xl border border-gold/25 bg-gold/[0.06] p-5">
                <h3 className="font-display text-[1.2rem] font-medium text-white">{m.title}</h3>
                <p className="copy-luxe mt-2 text-pretty">{m.block}</p>
              </div>
            ))}
          </div>
          {tied && (
            <fieldset className="mt-6">
              <legend className="font-bold text-white">{A.results.choosePriority}</legend>
              <div className="mt-3 flex flex-wrap gap-2.5">
                {minima.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    aria-pressed={priority === m.key}
                    onClick={() => onPriority(m.key)}
                    className={cn(
                      "min-h-[44px] rounded-full border px-5 text-sm font-semibold transition-colors duration-300",
                      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold/70",
                      priority === m.key
                        ? "border-gold/60 bg-gold/[0.12] text-white"
                        : "border-white/15 bg-white/[0.04] text-white/85 hover:border-white/30",
                    )}
                  >
                    {m.title}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </>
      )}

      {result.uncertain && <p className="copy-luxe mt-5 text-pretty">{A.results.uncertainty}</p>}
      <p className="copy-luxe mt-5 text-pretty">{A.results.closing}</p>
      <p className="mt-5 text-xs leading-relaxed text-orchid-faint">{A.results.disclaimer}</p>
    </GlassCard>
  );
}

function MasterclassCard({ onClick }: { onClick: () => void }) {
  return (
    <GlassCard accent="gold" interactive={false} spotlight={false} className="p-6 sm:p-9">
      <h2 className="text-balance font-display text-[1.5rem] font-medium leading-tight text-white sm:text-[1.85rem]">
        {A.masterclass.heading}
      </h2>
      <p className="copy-luxe mt-3 text-pretty">{A.masterclass.body}</p>
      <LuxeButton variant="foil" size="md" to={FREEDOM_MASTERCLASS_PATH} onClick={onClick} className="mt-6 min-h-[44px] w-full sm:w-auto">
        {A.masterclass.cta}
        <Arrow />
      </LuxeButton>
    </GlassCard>
  );
}

function SupportCard({
  stage,
  choice,
  onChoice,
  onOfferClick,
  onMasterclassClick,
}: {
  stage: FreedomStage;
  choice: FreedomSupportChoice | null;
  onChoice: (value: FreedomSupportChoice) => void;
  onOfferClick: (offer: string) => void;
  onMasterclassClick: () => void;
}) {
  const link = choice ? supportLink(choice, stage) : null;
  return (
    <GlassCard accent="gold" interactive={false} spotlight={false} className="p-6 sm:p-9">
      <fieldset>
        <legend className="text-balance font-display text-[1.35rem] font-medium leading-tight text-white sm:text-[1.6rem]">
          {A.support.heading}
        </legend>
        <p className="copy-luxe mt-2 text-pretty">{A.support.sub}</p>
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {A.support.options.map((option) => (
            <AnswerButton key={option.value} on={choice === option.value} onClick={() => onChoice(option.value)}>
              {option.label}
            </AnswerButton>
          ))}
        </div>
      </fieldset>
      {choice && (
        <div role="status" className="mt-5">
          {link ? (
            <LuxeButton variant="outline" size="sm" to={link.to} onClick={() => onOfferClick(choice)} className="min-h-[44px]">
              {link.label}
              <Arrow />
            </LuxeButton>
          ) : (
            <LuxeButton variant="quiet" to={FREEDOM_MASTERCLASS_PATH} onClick={onMasterclassClick} className="min-h-[44px]">
              {A.masterclass.cta}
            </LuxeButton>
          )}
        </div>
      )}
    </GlassCard>
  );
}

type SendState = "idle" | "sending" | "sent" | "notSent" | "unavailable";

function EmailCard({
  answers,
  stage,
  priority,
  support,
  source,
  honeypot,
  honeypotField,
}: {
  answers: FreedomAnswer[];
  stage: FreedomStage;
  priority: FreedomCategoryKey | null;
  support: FreedomSupportChoice | null;
  source: Record<string, string>;
  honeypot: () => HoneypotPayload;
  honeypotField: ReactElement;
}) {
  const alive = useAlive();
  const errorId = useId();
  const eventId = useRef(newEventId());
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<SendState>("idle");
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "sending") return;
    const address = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(address)) {
      setError("Please enter a valid email address.");
      return;
    }
    setState("sending");
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/practice-freedom-audit/results`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: {
            event_id: eventId.current,
            first_name: firstName.trim(),
            email: address,
            stage,
            answers,
            chosen_priority: priority,
            support,
            marketing_consent: consent,
            source,
          },
          ...honeypot(),
        }),
      });
      if (!alive.current) return;
      if (res.status === 404) {
        setState("unavailable");
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { error?: string; resultsEmailed?: boolean };
      if (!res.ok) {
        setState("idle");
        setError(
          res.status >= 400 && res.status < 500 && body.error
            ? body.error
            : `Something went wrong sending this. Please try again, or email ${contactPage.email}.`,
        );
        return;
      }
      if (body.resultsEmailed === false) {
        // A fresh id, so a later retry is a new request rather than a replay.
        eventId.current = newEventId();
        setState("notSent");
        return;
      }
      setSentTo(address);
      setState("sent");
    } catch {
      if (!alive.current) return;
      setState("idle");
      setError(`Something went wrong sending this. Please try again, or email ${contactPage.email}.`);
    }
  }

  return (
    <GlassCard accent="gold" interactive={false} spotlight={false} className="p-6 sm:p-9">
      <h2 className="text-balance font-display text-[1.35rem] font-medium leading-tight text-white sm:text-[1.6rem]">
        {A.email.heading}
      </h2>
      {state === "sent" ? (
        <p role="status" className="copy-luxe mt-4 text-pretty">
          {A.email.sentTo} <strong className="font-semibold text-white">{sentTo}</strong>.
        </p>
      ) : state === "unavailable" ? (
        <p role="status" className="copy-luxe mt-4 text-pretty">
          {A.email.unavailable}
        </p>
      ) : (
        <>
          <p className="copy-luxe mt-2 text-pretty">{A.email.sub}</p>
          <form onSubmit={handleSubmit} noValidate className="relative mt-6 space-y-5">
            {honeypotField}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <LuxeInput
                label={A.email.firstName}
                name="first_name"
                type="text"
                autoComplete="given-name"
                maxLength={40}
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value);
                  setError(null);
                }}
                className="min-h-[44px]"
              />
              <LuxeInput
                label={A.email.address}
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                  if (state === "notSent") setState("idle");
                }}
                aria-describedby={error ? errorId : undefined}
                className="min-h-[44px]"
              />
            </div>
            <label className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-white/85">
              <input
                type="checkbox"
                name="marketing_consent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-gold"
              />
              <span>{A.email.consent}</span>
            </label>
            {error && <FormError id={errorId}>{error}</FormError>}
            {state === "notSent" && <FormError>{A.email.notSent}</FormError>}
            <LuxeButton variant="foil" size="md" type="submit" disabled={state === "sending"} className="min-h-[44px]">
              {state === "sending" ? A.email.sending : A.email.submit}
            </LuxeButton>
            <p className="text-xs leading-relaxed text-orchid-faint">
              {A.email.privacyLead}{" "}
              <Link to="/privacy-policy" className="underline underline-offset-2 hover:text-gold">
                {A.email.privacy}
              </Link>
              .
            </p>
          </form>
        </>
      )}
    </GlassCard>
  );
}
