import { Navigate, useSearchParams } from "react-router";
import { Seo } from "@/components/Seo";
import { useHashScroll } from "@/hooks/useHashScroll";
import source from "@/content/ownerPreviews/group-edition.html?raw";
import "@/content/ownerPreviews/group-edition.css";

export const GPE_PUBLISHED = false;
export const GPE_PATH = "/profile-to-profit-group-practice-edition";
export const GPE_PREVIEW_PARAM = "gpe";
export const GPE_OFFER_SLUG = "from-profile-to-profit-group-practice-edition";

export default function ProfileToProfitGroupEdition() {
  const [params] = useSearchParams();
  useHashScroll();
  if (!GPE_PUBLISHED && params.get("preview") !== GPE_PREVIEW_PARAM) {
    return <Navigate to="/courses/from-profile-to-profit" replace />;
  }
  return (
    <>
      <Seo title="From Profile to Profit: Group Practice Edition | Boss Clinician" noindex />
      <p role="status" className="bg-gold/10 px-5 py-3 text-center text-sm text-ink">
        Draft for owner and legal review. Checkout is closed.
      </p>
      <div className="group-edition-preview" dangerouslySetInnerHTML={{ __html: source }} />
    </>
  );
}
