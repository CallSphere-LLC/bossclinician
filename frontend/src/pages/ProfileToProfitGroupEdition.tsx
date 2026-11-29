import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { Check, FileText } from "lucide-react";
import { Seo } from "@/components/Seo";
import { GlassCard } from "@/components/luxe/GlassCard";
import { LuxeButton } from "@/components/luxe/LuxeButton";
import { Section, SectionTitle } from "@/components/luxe/Section";
import { Container } from "@/components/ui/Container";

/**
 * From Profile to Profit: Group Practice Edition, the DRAFT sales page
 * (sheet row 266).
 *
 * Prepared, not published. Yvette asked for a separate product, sales page and
 * checkout at her approved $97, and to confirm the internal team-use license
 * and the sales copy before anything goes live. So:
 *
 * - Without `?preview=gpe` a visitor is sent to the Individual Edition page.
 * - The page is noindex and is not in any navigation or sitemap.
 * - Every line below is a fact from her request or from the files themselves
 *   (titles, formats, page counts). No benefit claims, no testimonials: those
 *   are hers to write. The draft banner says so on the page.
 * - The buy button is inert. The product and offer exist only as drafts
 *   (data/265-270-downloads.cjs), so the checkout would refuse the order anyway.
 *
 * To publish: confirm copy + license with her, publish product/offer, wire the
 * button to `/checkout/${GPE_OFFER_SLUG}`, flip GPE_PUBLISHED, and point the
 * Resource Hub card at GPE_PATH (content/resourceHubRelease.ts).
 */
export const GPE_PUBLISHED = false;
export const GPE_PATH = "/profile-to-profit-group-practice-edition";
export const GPE_PREVIEW_PARAM = "gpe";
export const GPE_OFFER_SLUG = "from-profile-to-profit-group-practice-edition";
const INDIVIDUAL_PATH = "/courses/from-profile-to-profit";

/** Her approved retail price (row 266). Shown here only; the offer row carries it for checkout. */
const PRICE = "$97";

const included = [
  {
    title: "From Profile to Profit: Group Practice Edition",
    detail: "Workbook, 39 pages. Fillable PDF and printable PDF.",
  },
  {
    title: "From Profile to Profit: Clinician Implementation Pack",
    detail: "13 pages. Fillable PDF and printable PDF.",
  },
];

export default function ProfileToProfitGroupEdition() {
  const [gate, setGate] = useState<"pending" | "open" | "closed">(GPE_PUBLISHED ? "open" : "pending");
  useEffect(() => {
    if (GPE_PUBLISHED) return;
    setGate(new URLSearchParams(window.location.search).get("preview") === GPE_PREVIEW_PARAM ? "open" : "closed");
  }, []);
  if (gate === "closed") return <Navigate to={INDIVIDUAL_PATH} replace />;
  if (gate === "pending") return <Seo title="From Profile to Profit: Group Practice Edition · Boss Clinician" noindex />;
  return <GroupEditionPage />;
}

function GroupEditionPage() {
  return (
    <>
      <Seo
        title="From Profile to Profit: Group Practice Edition · Boss Clinician"
        description="From Profile to Profit: Group Practice Edition, with the Clinician Implementation Pack. Printable and fillable digital downloads."
        canonicalPath={GPE_PATH}
        noindex={!GPE_PUBLISHED}
      />

      {!GPE_PUBLISHED && (
        <div role="status" className="border-b border-gold/40 bg-gold/10">
          <Container className="py-3 text-sm leading-relaxed text-gold">
            Draft for Yvette’s review. The sales copy and the internal team-use license terms still need her
            confirmation. This page is not published and checkout is not open.
          </Container>
        </div>
      )}

      <Section surface="deep" space="lg" aria-label="From Profile to Profit: Group Practice Edition">
        <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div>
            <h1 className="text-balance font-display text-4xl font-medium leading-[1.08] text-ink sm:text-5xl">
              From Profile to Profit: <em className="block font-normal text-gold">Group Practice Edition</em>
            </h1>
            {/* Her sales copy goes here once she supplies it (row 266: confirm sales copy before publishing). */}
            <p className="mt-6 max-w-[38rem] text-lg leading-relaxed text-orchid">
              Includes the Group Practice Edition and the Clinician Implementation Pack, each as a printable and a
              fillable PDF. Digital downloads only; no video is included.
            </p>
          </div>

          <GlassCard spotlight={false} interactive={false} className="p-6 lg:sticky lg:top-24">
            <h2 className="font-display text-2xl text-ink">Group Practice Edition</h2>
            <p className="mt-2 font-body text-4xl font-bold tabular-nums text-ink">{PRICE}</p>
            <p className="mt-1 text-sm text-orchid">Including the Clinician Implementation Pack</p>
            <div className="mt-5">
              {GPE_PUBLISHED ? (
                <LuxeButton to={`/checkout/${GPE_OFFER_SLUG}`} variant="foil" className="w-full">
                  Get the Group Practice Edition
                </LuxeButton>
              ) : (
                <LuxeButton variant="foil" className="w-full" disabled aria-disabled="true">
                  Checkout opens on publish
                </LuxeButton>
              )}
            </div>
          </GlassCard>
        </div>
      </Section>

      <Section space="lg" containerClassName="max-w-4xl">
        <SectionTitle align="left" rule={false} title="What’s included" />
        <ul className="mt-8 grid gap-5 sm:grid-cols-2">
          {included.map((item) => (
            <li key={item.title} className="flex gap-4 rounded-2xl border border-hairline p-6">
              <FileText aria-hidden className="mt-1 size-5 shrink-0 text-gold" />
              <div>
                <h3 className="font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 leading-relaxed text-orchid">{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
        <ul className="mt-8 space-y-3 text-orchid">
          <li className="flex gap-3">
            <Check aria-hidden className="mt-1 size-4 shrink-0 text-gold" />
            Delivered as downloads in your Boss Clinician library after purchase.
          </li>
          <li className="flex gap-3">
            <Check aria-hidden className="mt-1 size-4 shrink-0 text-gold" />
            The{" "}
            <Link to={INDIVIDUAL_PATH} className="text-gold underline underline-offset-4">
              Individual Edition
            </Link>{" "}
            is sold separately.
          </li>
        </ul>
      </Section>
    </>
  );
}
