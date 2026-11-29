import { Navigate, useLocation } from "react-router";
import CourseDetail from "@/pages/CourseDetail";
import { NET_COURSE_SLUG, NET_PATH, NET_PUBLISHED } from "@/content/notEveryonesTherapist";

/**
 * /courses/therapist-niche-clarity-accelerator (sheet row 262).
 *
 * Until Not Everyone's Therapist is published this is the ordinary course
 * page (now titled with the new name by the data script). Once NET_PUBLISHED
 * is true it is the client-navigation counterpart of the permanent redirect
 * the `redirects` table serves through nginx.
 */
export default function NotEveryonesTherapistLegacy() {
  const { search, hash } = useLocation();
  if (NET_PUBLISHED) return <Navigate to={NET_PATH + search + hash} replace />;
  return <CourseDetail slugOverride={NET_COURSE_SLUG} />;
}
