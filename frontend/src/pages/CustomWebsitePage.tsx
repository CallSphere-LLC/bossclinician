import { useParams } from "react-router";
import { PublishedWebsite } from "@/components/website/PublishedWebsite";
import NotFound from "@/pages/NotFound";

export default function CustomWebsitePage() {
  const { slug } = useParams();
  if (!slug || slug.length > 60 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return <NotFound />;
  return <PublishedWebsite key={slug} page={"custom:" + slug} />;
}
