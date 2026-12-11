import { Link, useParams } from "react-router";
import { motion } from "motion/react";
import { Check, Clock, Lock, PlayCircle, ShieldCheck } from "lucide-react";
import { Seo } from "@/components/Seo";
import { stripeTestMode } from "@/lib/paymentMode";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton, LuxePill } from "@/components/luxe/LuxeButton";
import { GoldRule, Section } from "@/components/luxe/Section";
import { Container } from "@/components/ui/Container";
import { RevealGroup, RevealItem } from "@/components/ui/Reveal";
import { useEntranceMotion } from "@/hooks/useEntranceMotion";
import { usePageData } from "@/hooks/usePageData";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { courseNode, productNode } from "@/seo/schema";
import { useHeadContext } from "@/ssr/context";
import { ssrKeys } from "@/ssr/keys";
import {
  priceLabel,
  type CourseDetailResponse,
  type CurriculumModule,
} from "@/components/course/CoursePriceLabel";
import CourseSalesPage from "@/components/course/CourseSalesPage";
import ImportedSalesPage, { hasImportedSalesPage } from "@/components/course/ImportedSalesPage";
import RampUpSalesPage from "@/components/course/RampUpSalesPage";
import FullyBookedSalesPage from "@/components/course/FullyBookedSalesPage";
import { CLOSED_OFFER_LABEL, parseSalesPage } from "@/components/course/salesPage";
import { OfferCountdown } from "@/components/countdown/OfferCountdown";
import { afterClosePath, saleClosed, timedOffer } from "@/lib/countdown";
import { NbccApproval } from "@/components/ce/NbccApproval";
import { NBCC_COURSE_SLUGS } from "@/content/nbcc";
import protectionPreview from "@/content/ownerPreviews/protection-edition.html?raw";
import "@/content/ownerPreviews/protection-edition.css";

/**
 * The sales page for one course.
 *
 * Every product URL the business has ever published points here. The redirect
 * map sends 55 legacy bossclinician.com paths — `/fullybooked`,
 * `/credentialwithconfidencekit`, `/Practice-Protection-Pack` and the rest — to
 * `/courses/<slug>`, so this route is what stands between those links and a
 * 404 on the day the domain moves.
 *
 * The curriculum is shown as an outline because it sells: fourteen lesson
 * titles say more about what someone is buying than a paragraph does. The API
 * sends titles and lengths only — no bodies, no video URLs — so there is
 * nothing here to gate.
 */

function totalMinutes(modules: CurriculumModule[]): number {
  return modules.reduce(
    (sum, m) => sum + m.lessons.reduce((s, l) => s + (l.durationMinutes || 0), 0),
    0,
  );
}

function lessonCount(modules: CurriculumModule[]): number {
  return modules.reduce((sum, m) => sum + m.lessons.length, 0);
}

export default function CourseDetail({ slugOverride }: { slugOverride?: string } = {}) {
  const { slug: routeSlug = "" } = useParams();
  const slug = slugOverride || routeSlug;
  const { origin } = useHeadContext();
  const reduceMotion = useEntranceMotion();

  // `owned` is the one field an anonymous server render cannot know, so a
  // signed-in reader — and only a signed-in reader — re-reads the course.
  const request = usePageData<CourseDetailResponse>(
    ssrKeys.courseDetail(slug),
    () => api.courseDetail(slug) as Promise<CourseDetailResponse>,
    { revalidateForMembers: true },
  );

  if (slug === "private-practice-protection-pack" && request.status === "ready") {
    const offer = request.data.offers.find((item) => item.slug === slug && item.available && !saleClosed(item.deadline));
    const purchase = request.data.owned
      ? '<a class="btn" href="/library/private-practice-protection-pack">Access your resources</a>'
      : offer
        ? '<a class="btn" href="/checkout/private-practice-protection-pack">Get the Practice Protection Pack</a>'
        : '<p>Checkout is currently unavailable.</p>';
    const asset = protectionPreview
      .replace('<div class="price">$197</div>', offer ? `<div class="price">${priceLabel(offer)}</div>` : "")
      .replace('<span class="btn" aria-disabled="true">Checkout opens after approval</span>', purchase);
    return (
      <>
        <Seo
          title="Private Practice Protection Pack: 2027 Expanded Edition"
          description="Bring your clinical, financial, privacy and administrative paperwork together with customizable private practice resources for mental health professionals."
          canonicalPath="/courses/private-practice-protection-pack"
        />
        <div className="protection-edition-preview" dangerouslySetInnerHTML={{ __html: asset }} />
      </>
    );
  }

  if (request.status === "loading") {
    return (
      <>
        {/* On the server this branch means only one thing: the loader could not
            read the course. This is where 55 legacy product URLs land, and
            answering 200 would file every one of them in the index under the
            site's default title and description, so the crawler is told the
            page is temporarily unavailable and to come back. */}
        <Seo title="Loading… | Boss Clinician" noindex httpStatus={503} />
        <div className="flex min-h-[60vh] items-center justify-center">
          <span
            className="size-9 animate-spin rounded-full border-2 border-lilac border-t-plum"
            role="status"
            aria-label="Loading"
          />
        </div>
      </>
    );
  }

  // Checked ahead of the missing branch: an API that is merely unreachable must
  // not answer a live product URL with "retired" — and, since this page is
  // server-rendered, must not answer it with HTTP 404 either. That would drop
  // the page out of the index over an outage that lasted a minute.
  if (request.status === "error") {
    return (
      <Section className="py-24">
        <Container className="max-w-2xl text-center">
          <h1 className="font-display text-3xl text-ink">Something went wrong</h1>
          <p className="mt-4 text-orchid">
            Please refresh the page — this is on us, not you.
          </p>
        </Container>
      </Section>
    );
  }

  if (request.status === "missing") {
    return (
      <>
        <Seo
          title="Course not found · Boss Clinician"
          description="This course is no longer available."
          httpStatus={404}
          noindex
        />
        <Section className="py-24">
          <Container className="max-w-2xl text-center">
            <h1 className="font-display text-4xl text-ink">We couldn't find that one</h1>
            <p className="mt-4 text-orchid">
              It may have been renamed or retired. Everything currently available is in the
              training library.
            </p>
            <div className="mt-8 flex justify-center gap-3">
              <LuxeButton to="/courses" variant="foil">
                Browse the library
              </LuxeButton>
              <LuxeButton to="/contact" variant="outline">
                Ask Yvette
              </LuxeButton>
            </div>
          </Container>
        </Section>
      </>
    );
  }

  // Standalone pricing only; bundle offers and entitlements remain intact.
  const course = request.data.slug === "credential-with-confidence"
    ? { ...request.data, offers: request.data.offers.filter((offer) => offer.slug === "credential-with-confidence") }
    : request.data;
  // A course with long-form copy in `sales_page` (migration 128) gets the
  // sales layout; everything else keeps the catalogue layout below.
  const salesPage = parseSalesPage((course as { salesPage?: unknown }).salesPage);

  const minutes = totalMinutes(course.modules);
  const lessons = lessonCount(course.modules);
  const hasCurriculum = lessons > 0;
  const features = Array.isArray(course.features) ? (course.features as string[]) : [];

  // Sale deadline (sheet row 250), for the catalogue layout's buy panel. An
  // offer whose sale has ended is not sold here: its row becomes one button to
  // where the owner sends latecomers, unless an offer still on sale already
  // leads there. All of it is read from the server's answer, never from this
  // device's clock, so the server render and the first paint agree.
  const openOffers = course.offers.filter((offer) => !saleClosed(offer.deadline));
  const afterCloseLinks = Array.from(
    new Set(course.offers.filter((offer) => offer.available).map((offer) => afterClosePath(offer.deadline))),
  ).filter(
    (path) => path !== "" && !openOffers.some((offer) => offer.available && `/checkout/${offer.slug}` === path),
  );
  const timed = timedOffer(course.offers);

  const starterSuite = course.slug === "private-practice-starter-suite";
  const schemaInput = {
    title: course.title,
    description: course.description || course.subtitle,
    slug: course.slug,
    image: course.image,
    // A price whose sale has ended is not a price anyone can pay.
    offers: openOffers,
    totalMinutes: minutes,
  };

  return (
    <>
      <Seo
        title={starterSuite ? "Private Practice Starter Course for Therapists | Boss Clinician" : `${course.title} · Boss Clinician`}
        description={starterSuite
          ? "Learn how to prepare for a mental health private practice with three self-paced lessons, worksheets and startup resources."
          : course.description || course.subtitle}
        image={course.image}
        jsonLd={[
          courseNode(origin, schemaInput),
          // A sales page is a course and a thing with a price at the same time,
          // and merchant results are built from Product/Offer rather than
          // Course/Offer. Both describe the one URL.
          productNode(origin, schemaInput),
        ]}
      />

      {hasImportedSalesPage(course.slug) ? (
        <ImportedSalesPage course={course} />
      ) : course.slug === "ramp-up-rate-formula" ? (
        <RampUpSalesPage course={course} />
      ) : course.slug === "fully-booked-toolkit" ? (
        <FullyBookedSalesPage course={course} />
      ) : salesPage ? (
        <CourseSalesPage course={course} page={salesPage} />
      ) : (
        <>
          <Section className="pt-16 sm:pt-24">
            <Container>
              <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                >
                  <Link
                    to="/courses"
                    className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-orchid-dim transition-colors hover:text-gold"
                  >
                    ← The training library
                  </Link>

                  <h1 className="mt-5 font-display text-[length:min(2.25rem,11vw)] leading-tight text-ink sm:text-5xl">
                    {course.title}
                  </h1>

                  {course.subtitle && (
                    <p className="mt-4 text-lg leading-relaxed text-orchid">{course.subtitle}</p>
                  )}

                  <div className="mt-6 flex flex-wrap items-center gap-2.5">
                    {course.owned && <LuxePill accent="green">You own this</LuxePill>}
                    {hasCurriculum && (
                      <LuxePill accent="neutral">
                        {lessons} {lessons === 1 ? "lesson" : "lessons"}
                      </LuxePill>
                    )}
                    {minutes > 0 && (
                      <LuxePill accent="neutral">
                        {minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} hours`}
                      </LuxePill>
                    )}
                    <LuxePill accent="gold">Lifetime access</LuxePill>
                  </div>

                  {course.description && (
                    <p className="mt-8 whitespace-pre-line text-[1.05rem] leading-relaxed text-orchid">
                      {course.description}
                    </p>
                  )}

                  {features.length > 0 && (
                    <div className="mt-10">
                      <GoldRule />
                      <h2 className="mt-8 font-display text-2xl text-ink">What's inside</h2>
                      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                        {features.map((feature) => (
                          <li key={feature} className="flex gap-3 text-orchid">
                            <Check className="mt-0.5 size-4 shrink-0 text-gold" aria-hidden />
                            <span className="text-[0.95rem] leading-relaxed">{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </motion.div>

                {/* The buy panel sticks on desktop: the curriculum below is long,
                    and a price that scrolls away is a price nobody acts on. */}
                <aside className="lg:sticky lg:top-28">
                  <GlassCard accent="gold" spotlight={false} interactive={false} className="p-7">
                    {course.image && (
                      <img
                        src={course.image}
                        alt=""
                        className="mb-6 aspect-[4/3] w-full rounded-xl object-cover"
                        loading="lazy"
                      />
                    )}

                    {stripeTestMode() && (
                      <p role="status" className="mb-5 rounded-xl border border-gold/40 bg-gold/10 p-4 text-sm text-gold">
                        Test mode — no real payments.
                      </p>
                    )}
                    {course.owned ? (
                      <>
                        <p className="text-sm text-orchid">
                          This is already in your library.
                        </p>
                        <LuxeButton to="/library" variant="foil" className="mt-5 w-full">
                          Open it
                        </LuxeButton>
                      </>
                    ) : openOffers.length + afterCloseLinks.length > 0 ? (
                      <div className="space-y-5">
                        {/* The sale deadline, above the prices it applies to. The
                            server render is the plain "Offer ends ..." sentence; the
                            ticking boxes come from a fresh read after mount. */}
                        {timed && (
                          <OfferCountdown slug={timed.slug} deadline={timed.deadline} align="center" />
                        )}
                        {openOffers.map((offer) => (
                          <div key={offer.slug} className="border-b border-hairline pb-5 last:border-0 last:pb-0">
                            <p className="font-display text-2xl text-ink">{priceLabel(offer)}</p>
                            {offer.checkoutHeadline && (
                              <p className="mt-1.5 text-sm text-orchid-dim">{offer.checkoutHeadline}</p>
                            )}
                            {offer.available ? <LuxeButton
                              to={`/checkout/${offer.slug}`}
                              variant="foil"
                              className="mt-4 w-full"
                            >
                              {offer.pricingType === "free"
                                ? "Get it free"
                                : course.slug === "client-consultation-call-script"
                                  ? "Get the Consultation Call Script"
                                  : "Buy course"}
                            </LuxeButton> : (
                              <p className="mt-4 text-sm leading-relaxed text-orchid-dim">{offer.unavailableReason}</p>
                            )}
                          </div>
                        ))}
                        {/* A sale that has ended: no price (it can no longer be
                            paid), only the way on to the current offer. */}
                        {afterCloseLinks.map((path) => (
                          <div key={path} className="border-b border-hairline pb-5 last:border-0 last:pb-0">
                            <p className="text-sm leading-relaxed text-orchid">That sale has ended.</p>
                            <LuxeButton to={path} variant="foil" className="mt-4 w-full">
                              {CLOSED_OFFER_LABEL}
                            </LuxeButton>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <>
                        <p className="text-sm leading-relaxed text-orchid">
                          {course.priceText
                            ? course.priceText
                            : "Enrollment will open when this course’s price and materials are ready."}
                        </p>
                        <LuxeButton to="/contact" variant="foil" className="mt-5 w-full">
                          Ask about this course
                        </LuxeButton>
                      </>
                    )}

                    <p className="mt-6 flex items-start gap-2.5 text-xs leading-relaxed text-orchid-faint">
                      <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-gold/70" aria-hidden />
                      Secure checkout. Your card details never touch our servers.
                    </p>
                  </GlassCard>
                </aside>
              </div>
            </Container>
          </Section>

          {hasCurriculum && (
            <Section className="pb-24">
              <Container className="max-w-3xl">
                <GoldRule />
                <h2 className="mt-10 font-display text-3xl text-ink">What you'll work through</h2>

                <RevealGroup className="mt-8 space-y-5">
                  {course.modules.map((module, index) => (
                    <RevealItem key={module.id}>
                      <GlassCard spotlight={false} interactive={false} className="p-6">
                        <div className="flex items-baseline gap-3">
                          <span className="font-display text-sm text-gold">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <h3 className="font-display text-xl text-ink">{module.title}</h3>
                        </div>

                        {module.summary && (
                          <p className="mt-2.5 text-sm leading-relaxed text-orchid-dim">
                            {module.summary}
                          </p>
                        )}

                        {module.lessons.length > 0 && (
                          <ul className="mt-5 space-y-1">
                            {module.lessons.map((lesson) => (
                              <li
                                key={lesson.id}
                                className="flex items-center gap-3 border-t border-hairline py-2.5 first:border-0"
                              >
                                {lesson.preview ? (
                                  <PlayCircle className="size-4 shrink-0 text-gold" aria-hidden />
                                ) : (
                                  <Lock className="size-4 shrink-0 text-orchid-faint" aria-hidden />
                                )}
                                <span className="min-w-0 flex-1 text-[0.95rem] text-orchid">
                                  {lesson.title}
                                </span>
                                {lesson.preview && (
                                  <span className="text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-gold">
                                    Free preview
                                  </span>
                                )}
                                {lesson.durationMinutes > 0 && (
                                  <span
                                    className={cn(
                                      "flex shrink-0 items-center gap-1 text-xs text-orchid-faint",
                                    )}
                                  >
                                    <Clock className="size-3" aria-hidden />
                                    {lesson.durationMinutes}m
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </GlassCard>
                    </RevealItem>
                  ))}
                </RevealGroup>
              </Container>
            </Section>
          )}
        </>
      )}

      {NBCC_COURSE_SLUGS.has(course.slug) && (
        <Section surface="deep" space="sm" aria-label="Continuing education accreditation" containerClassName="max-w-3xl">
          <NbccApproval />
        </Section>
      )}
    </>
  );
}
