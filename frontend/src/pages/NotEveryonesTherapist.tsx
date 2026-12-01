import { useEffect, useState } from "react";
import { Navigate } from "react-router";
import { Seo } from "@/components/Seo";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { GoldRule, Section, SectionTitle } from "@/components/luxe/Section";
import { Container } from "@/components/ui/Container";
import { usePageData } from "@/hooks/usePageData";
import { api } from "@/lib/api";
import { commerceApi, type OfferBump } from "@/lib/commerceApi";
import { stripeTestMode } from "@/lib/paymentMode";
import { ssrKeys } from "@/ssr/keys";
import {
  money,
  priceLabel,
  type CourseDetailResponse,
  type CourseOffer,
} from "@/components/course/CoursePriceLabel";
import { saleClosed } from "@/lib/countdown";
import {
  NET_ADDON_PRODUCT_SLUG,
  NET_COURSE_SLUG,
  NET_LEGACY_PATH,
  NET_PATH,
  NET_PREVIEW_PARAM,
  NET_PUBLISHED,
  net,
  netImages,
} from "@/content/notEveryonesTherapist";

/**
 * Not Everyone's Therapist: the sales page (sheet row 262).
 *
 * Her page, rebuilt in the site's own system rather than pasted as a
 * stand-alone document: the luxe sections, foil buttons and night/light
 * tokens, so it follows the visitor's theme like every other sales page.
 *
 * Everything that costs money is read from the live catalogue (offer 35 via
 * the course row that still carries the old slug), never typed here; see
 * content/notEveryonesTherapist.ts for why her "$27" is not.
 *
 * Held until NET_PUBLISHED: without `?preview=net` a visitor is sent to the
 * old address, which keeps selling under the new name.
 */

const ctaTarget = (offer: CourseOffer | undefined) =>
  offer && offer.available && !saleClosed(offer.deadline) ? `/checkout/${encodeURIComponent(offer.slug)}` : null;

/** The page and its gate. The query string is read after mount, as on /retreats. */
export default function NotEveryonesTherapist() {
  const [gate, setGate] = useState<"pending" | "open" | "closed">(NET_PUBLISHED ? "open" : "pending");
  useEffect(() => {
    if (NET_PUBLISHED) return;
    setGate(new URLSearchParams(window.location.search).get("preview") === NET_PREVIEW_PARAM ? "open" : "closed");
  }, []);
  if (gate === "closed") return <Navigate to={NET_LEGACY_PATH} replace />;
  if (gate === "pending") return <Seo title={net.seo.title} noindex />;
  return <NetSalesPage />;
}

function NetSalesPage() {
  const request = usePageData<CourseDetailResponse>(
    ssrKeys.courseDetail(NET_COURSE_SLUG),
    () => api.courseDetail(NET_COURSE_SLUG) as Promise<CourseDetailResponse>,
    { revalidateForMembers: true },
  );
  const course = request.status === "ready" ? request.data : undefined;
  const offer = course?.offers.find((o) => o.slug === NET_COURSE_SLUG) ?? course?.offers[0];
  const price = NET_PUBLISHED ? (offer ? priceLabel(offer) : "") : "$67";
  const owned = Boolean(course?.owned);
  const checkout = NET_PUBLISHED ? ctaTarget(offer) : null;
  const offerSlug = offer?.slug;

  // The add-on is described only while the checkout actually offers it: the
  // unchecked order bump on this offer (held until Yvette confirms it).
  const [addon, setAddon] = useState<{ bump: OfferBump; standalone: string } | null>(null);
  useEffect(() => {
    if (!NET_PUBLISHED || !offerSlug || owned) return;
    let live = true;
    void commerceApi
      .getOffer(offerSlug)
      .then(async (view) => {
        const bump = view.bumps.find((b) => b.product.slug === NET_ADDON_PRODUCT_SLUG);
        if (!bump) return;
        // "Standalone price" is the add-on product's own live price, when it has one.
        const standalone = await (api.courseDetail(NET_ADDON_PRODUCT_SLUG) as Promise<CourseDetailResponse>)
          .then((detail) => {
            const own = detail.offers.find((o) => o.slug === NET_ADDON_PRODUCT_SLUG && o.pricingType === "one_time");
            return own ? priceLabel(own) : "";
          })
          .catch(() => "");
        if (live) setAddon({ bump, standalone });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [offerSlug, owned]);

  const buy = (label: string, className?: string) =>
    !NET_PUBLISHED ? (
      <LuxeButton variant="foil" className={className} disabled>
        {label}: {price}
      </LuxeButton>
    ) : owned ? (
      <LuxeButton to={`/library/${encodeURIComponent(NET_COURSE_SLUG)}`} variant="foil" className={className}>
        {net.ownedCta}
      </LuxeButton>
    ) : checkout ? (
      <LuxeButton to={checkout} variant="foil" className={className}>
        {price ? `${label}: ${price}` : label}
      </LuxeButton>
    ) : request.status === "loading" ? null : (
      <p className="text-sm text-orchid">{offer?.unavailableReason || "Enrollment is currently unavailable."}</p>
    );

  return (
    <div className="net-page">
      <Seo
        title={net.seo.title}
        description={net.seo.description}
        image={netImages.bundle.src}
        canonicalPath={NET_PATH}
        noindex={!NET_PUBLISHED}
      />

      {!NET_PUBLISHED && (
        <p role="status" className="bg-gold/10 px-5 py-3 text-center text-sm text-ink">
          Draft for owner review. The updated training and its checkout are closed.
        </p>
      )}

      {/* ── Hero: her full-bleed photograph, copy over the veil ─────────── */}
      <Section
        surface="deep"
        space="sm"
        bleed
        seam={false}
        data-media-surface
        aria-label="Not Everyone’s Therapist"
        className="net-photo-band !py-0"
        backdrop={
          <>
            <img
              src={netImages.hero.src}
              alt=""
              aria-hidden
              width={netImages.hero.width}
              height={netImages.hero.height}
              fetchPriority="high"
              decoding="async"
              className="pointer-events-none absolute inset-x-0 top-0 h-[18rem] w-full object-cover object-[center_30%] sm:h-[26rem] lg:inset-y-0 lg:left-auto lg:right-0 lg:h-full lg:w-[62%]"
            />
            {/* Phone: the photo fades down into the copy. Desktop: it fades left. */}
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 h-[18rem] bg-gradient-to-b from-transparent via-night-deep/70 via-55% to-night-deep to-[72%] sm:h-[26rem] lg:hidden"
            />
            <div
              aria-hidden
              className="absolute inset-0 hidden bg-gradient-to-r from-night-deep from-40% via-night-deep/80 via-55% to-transparent to-90% lg:block"
            />
          </>
        }
      >
        <Container>
          <div className="pb-14 pt-[12rem] sm:pt-[19rem] lg:max-w-[38rem] lg:py-28 xl:py-32">
            <span className="eyebrow-luxe">{net.hero.eyebrow}</span>
            <h1 className="text-balance font-display text-[clamp(2.1rem,9vw,3.7rem)] font-medium leading-[1.06] text-white sm:text-6xl lg:text-[4.4rem]">
              {net.hero.titleLead} <em className="block font-normal text-gold">{net.hero.titleAccent}</em>
            </h1>
            <p className="mt-6 font-display text-2xl leading-snug text-white/90 sm:text-[1.75rem]">{net.hero.lead}</p>
            {net.hero.body.map((p) => (
              <p key={p} className="mt-5 max-w-[34rem] leading-relaxed text-white/80">
                {p}
              </p>
            ))}
            {stripeTestMode() && (
              <p role="status" className="mt-6 rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm text-gold">
                Test mode: no real payments.
              </p>
            )}
            <div className="mt-8">{buy(net.hero.cta, "w-full sm:w-auto")}</div>
            <p className="mt-4 text-sm text-white/70">{net.hero.note}</p>
            <p className="mt-2 text-sm text-white/80">One-time purchase with continuing access.</p>
          </div>
        </Container>
      </Section>

      {/* ── Does this sound familiar? ──────────────────────────────────── */}
      <Section space="lg">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1fr)] lg:gap-16">
          <img
            src={netImages.familiar.src}
            alt={netImages.familiar.alt}
            width={netImages.familiar.width}
            height={netImages.familiar.height}
            loading="lazy"
            decoding="async"
            className="aspect-[4/5] max-h-[30rem] w-full rounded-2xl object-cover lg:max-h-none"
          />
          <div>
            <SectionTitle align="left" rule={false} eyebrow={net.familiar.eyebrow} title={net.familiar.title} />
            {net.familiar.body.map((p) => (
              <p key={p} className="copy-luxe mt-5">
                {p}
              </p>
            ))}
            <p className="mt-7 border-l border-gold/60 pl-5 font-display text-xl italic leading-relaxed text-ink sm:text-2xl">
              {net.familiar.callout}
            </p>
          </div>
        </div>
      </Section>

      {/* ── The riches are in the niches ───────────────────────────────── */}
      <Section surface="deep" space="lg" containerClassName="max-w-3xl">
        <SectionTitle eyebrow={net.belief.eyebrow} title={net.belief.title} />
        <div className="mt-8 space-y-5 text-center">
          {net.belief.body.map((p) => (
            <p key={p} className="copy-luxe">
              {p}
            </p>
          ))}
        </div>
      </Section>

      {/* ── Picture the difference ─────────────────────────────────────── */}
      <Section space="lg">
        <SectionTitle eyebrow={net.picture.eyebrow} title={net.picture.title} />
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {net.picture.items.map((item) => (
            <GlassCard key={item.title} spotlight={false} interactive={false} className="overflow-hidden">
              <img
                src={item.image.src}
                alt={item.image.alt}
                width={item.image.width}
                height={item.image.height}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full object-cover md:aspect-[4/5]"
              />
              <div className="p-6">
                <h3 className="font-display text-2xl leading-snug text-ink">{item.title}</h3>
                <p className="mt-3 leading-relaxed text-orchid">{item.body}</p>
              </div>
            </GlassCard>
          ))}
        </div>
        <p className="copy-luxe mx-auto mt-8 max-w-2xl text-center">{net.picture.note}</p>
      </Section>

      {/* ── The ALIGN Method ───────────────────────────────────────────── */}
      <Section surface="raised" space="lg" containerClassName="max-w-4xl">
        <SectionTitle eyebrow={net.align.eyebrow} title={net.align.title} body={net.align.body} />
        <ol className="mt-10 grid gap-3">
          {net.align.steps.map((step) => (
            <li
              key={step.letter}
              className="grid grid-cols-[3rem_1fr] items-center gap-4 rounded-2xl border border-hairline bg-night/60 p-3 sm:grid-cols-[4rem_1fr] sm:gap-5 sm:p-4"
            >
              <span
                aria-hidden
                className="net-contrast-label grid size-12 place-items-center rounded-xl bg-plum font-display text-3xl text-white sm:size-16 sm:text-[2.6rem]"
              >
                {step.letter}
              </span>
              <div>
                <h3 className="font-display text-xl text-ink sm:text-2xl">{step.title}</h3>
                <p className="mt-1 text-[0.95rem] leading-relaxed text-orchid">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-10 text-center">{buy(net.align.cta, "w-full sm:w-auto")}</div>
      </Section>

      {/* ── What's inside ──────────────────────────────────────────────── */}
      <Section space="lg" containerClassName="max-w-5xl">
        <SectionTitle eyebrow={net.inside.eyebrow} title={net.inside.title} body={net.inside.body} />
        <img
          src={netImages.bundle.src}
          alt={netImages.bundle.alt}
          width={netImages.bundle.width}
          height={netImages.bundle.height}
          loading="lazy"
          decoding="async"
          className="mx-auto mt-10 w-full max-w-4xl rounded-2xl object-cover"
        />
        <p className="mx-auto mt-4 max-w-2xl text-center text-xs leading-relaxed text-orchid-dim">{net.inside.mockupNote}</p>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          {net.inside.lessons.map((lesson, index) => (
            <GlassCard
              key={lesson.title}
              spotlight={false}
              interactive={false}
              className={index === net.inside.lessons.length - 1 ? "p-6 sm:col-span-2" : "p-6"}
            >
              <span className="eyebrow-luxe !mb-2">{lesson.label}</span>
              <h3 className="font-display text-2xl text-ink">{lesson.title}</h3>
              <p className="mt-2 leading-relaxed text-orchid">{lesson.body}</p>
            </GlassCard>
          ))}
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {net.inside.workbooks.map((book) => (
            <GlassCard key={book.title} accent="plum" spotlight={false} interactive={false} className="p-6">
              <span className="eyebrow-luxe !mb-2">{book.label}</span>
              <h3 className="font-display text-2xl text-ink">{book.title}</h3>
              <p className="mt-2 leading-relaxed text-orchid">{book.body}</p>
            </GlassCard>
          ))}
        </div>
        <p className="copy-luxe mx-auto mt-8 max-w-2xl text-center">{net.inside.outcome}</p>
      </Section>

      {/* ── For your stage ─────────────────────────────────────────────── */}
      <Section surface="raised" space="lg">
        <SectionTitle eyebrow={net.stages.eyebrow} title={net.stages.title} />
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {net.stages.items.map((stage) => (
            <GlassCard key={stage.title} spotlight={false} interactive={false} className="overflow-hidden">
              <img
                src={stage.image.src}
                alt={stage.image.alt}
                width={stage.image.width}
                height={stage.image.height}
                loading="lazy"
                decoding="async"
                className="aspect-[4/3] w-full object-cover md:aspect-[4/5]"
              />
              <h3 className="net-contrast-label px-6 py-4 font-display text-2xl text-white" style={{ backgroundColor: stage.tone }}>
                {stage.title}
              </h3>
              <p className="p-6 leading-relaxed text-orchid">{stage.body}</p>
            </GlassCard>
          ))}
        </div>
      </Section>

      {/* ── Meet your coach ────────────────────────────────────────────── */}
      <Section space="lg">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] lg:gap-16">
          <img
            src={netImages.yvette.src}
            alt={netImages.yvette.alt}
            width={netImages.yvette.width}
            height={netImages.yvette.height}
            loading="lazy"
            decoding="async"
            className="mx-auto aspect-[4/5] max-h-[30rem] w-full rounded-2xl object-cover object-[center_28%] lg:max-h-none"
          />
          <div>
            <SectionTitle align="left" eyebrow={net.coach.eyebrow} title={net.coach.title} />
            {net.coach.body.map((p) => (
              <p key={p} className="copy-luxe mt-5">
                {p}
              </p>
            ))}
          </div>
        </div>
      </Section>

      {/* ── FAQ ────────────────────────────────────────────────────────── */}
      <Section surface="deep" space="lg" containerClassName="max-w-3xl">
        <SectionTitle eyebrow={net.faq.eyebrow} title={net.faq.title} />
        <div className="mt-8 divide-y divide-hairline border-y border-hairline">
          {net.faq.items.map((item) => (
            <details key={item.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold [&::-webkit-details-marker]:hidden">
                {item.q}
                <span aria-hidden className="text-xl leading-none text-gold transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 leading-relaxed text-orchid">{item.a}</p>
            </details>
          ))}
        </div>
      </Section>

      {/* ── Your next move ─────────────────────────────────────────────── */}
      <Section surface="raised" space="xl" containerClassName="max-w-3xl" aria-label={net.offer.title}>
        <SectionTitle eyebrow={net.offer.eyebrow} title={net.offer.title} />
        <img
          src={netImages.bundleOffer.src}
          alt={netImages.bundleOffer.alt}
          width={netImages.bundleOffer.width}
          height={netImages.bundleOffer.height}
          loading="lazy"
          decoding="async"
          className="mx-auto mt-10 w-full max-w-xl rounded-2xl"
        />
        <div className="mt-8 text-center">
          <h3 className="font-display text-3xl text-ink">{net.offer.product}</h3>
          {price && !owned && (
            <p className="mt-4 text-5xl font-bold tabular-nums text-gold">{price}</p>
          )}
          {NET_PUBLISHED && offer?.checkoutHeadline && !owned && <p className="mt-2 text-sm text-orchid-dim">{offer.checkoutHeadline}</p>}
          <p className="mx-auto mt-5 max-w-xl text-orchid">{net.offer.includes}</p>
          <GoldRule className="mx-auto mt-7" />
          <p className="mx-auto mt-7 max-w-xl font-display text-2xl leading-snug text-ink">{net.offer.tagline}</p>
          <div className="mt-8">{buy(net.offer.cta, "w-full sm:w-auto")}</div>
        </div>

        {!NET_PUBLISHED && !owned && (
          <GlassCard accent="plum" spotlight={false} interactive={false} className="mx-auto mt-12 max-w-2xl p-6 sm:p-8">
            <h3 className="font-display text-2xl text-ink">Checkout preview</h3>
            <p className="mt-3 text-orchid">Retail $67. Designated promotional offer $27.</p>
            <label className="mt-4 flex items-center gap-3 text-ink">
              <input type="checkbox" disabled /> Add From Profile to Profit: Individual Edition for $27
            </label>
            <p className="mt-3 text-sm text-orchid">Promotional total with the optional workbook is $54 before tax.</p>
          </GlassCard>
        )}

        {addon && offer && checkout && (
          <GlassCard accent="plum" spotlight={false} interactive={false} className="mx-auto mt-12 max-w-2xl p-6 sm:p-8">
            <span className="eyebrow-luxe !mb-2">{net.addon.eyebrow}</span>
            <h3 className="font-display text-2xl text-ink">{net.addon.title}</h3>
            <p className="mt-4 text-ink">
              <strong>{net.addon.product}</strong>
              <br />
              <span className="tabular-nums text-orchid">
                {addon.standalone ? `Standalone price ${addon.standalone} · ` : ""}Add-on {addon.bump.formattedAmount}
              </span>
            </p>
            <p className="mt-3 leading-relaxed text-orchid">{net.addon.body}</p>
            <p className="mt-3 text-sm text-orchid-dim">{net.addon.lounge}</p>
            <dl className="mt-5 grid gap-1 border-t border-hairline pt-4 text-sm text-orchid">
              <div className="flex justify-between gap-3">
                <dt>{net.offer.product}</dt>
                <dd className="font-bold tabular-nums text-ink">{price}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>{net.addon.product}</dt>
                <dd className="font-bold tabular-nums text-ink">{addon.bump.formattedAmount}</dd>
              </div>
              <div className="mt-2 flex justify-between gap-3 border-t border-hairline pt-3 text-base">
                <dt className="font-semibold text-ink">{net.addon.orderTotal}</dt>
                <dd className="font-bold tabular-nums text-ink">
                  {money(offer.amountCents + addon.bump.amountCents, offer.currency)}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-orchid-dim">{net.addon.taxes}</p>
          </GlassCard>
        )}

        <p className="mx-auto mt-10 max-w-xl text-center text-xs leading-relaxed text-orchid-dim">{net.footerNote}</p>
      </Section>
    </div>
  );
}
