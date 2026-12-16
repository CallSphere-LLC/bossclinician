import { z } from "zod";
import { blogSchema, blogUpdateSchema, courseSchema, courseUpdateSchema, testimonialSchema, testimonialUpdateSchema, resourceSchema, resourceUpdateSchema, pageUpdateSchema } from "../../validation/schemas";
import { createSchema as tagsCreate, updateSchema as tagsUpdate } from "../../routes/admin/tags";
import { createSchema as segmentsCreate, updateSchema as segmentsUpdate } from "../../routes/admin/segments";
import { createSchema as contactsCreate, updateSchema as contactsUpdate } from "../../routes/admin/contacts";
import { createSchema as membersCreate, updateSchema as membersUpdate } from "../../routes/admin/members";
import { formSchema } from "../../routes/admin/formsV2";
import { eventSchema } from "../../routes/admin/events";
import { sequenceSchema } from "../../routes/admin/sequences";
import { assessmentSchema } from "../../routes/admin/assessments";
import { automationSchema } from "../../routes/admin/automationsV2";
import { couponCreateSchema, couponUpdateSchema } from "../../routes/admin/sales";
import { retreatUpdateSchema } from "../../routes/admin/retreats";
import { redirectSchema, redirectUpdateSchema } from "../../routes/admin/redirects";
import { offerCreateSchema, offerUpdateSchema } from "../../validation/commerceSchemas";

type Resource = { key: string; path: string; create?: z.ZodType; update?: z.ZodType; method?: "PUT" | "PATCH"; identifier?: "slug"; delete?: boolean; detail?: boolean };
/** These are the actual handlers' validators, never a model-invented API contract. */
export const ADMIN_RESOURCES: Resource[] = [
  { key: "blog", path: "/admin/blog", create: blogSchema, update: blogUpdateSchema },
  { key: "courses", path: "/admin/courses", create: courseSchema, update: courseUpdateSchema },
  { key: "testimonials", path: "/admin/testimonials", create: testimonialSchema, update: testimonialUpdateSchema },
  { key: "resources", path: "/admin/resources", create: resourceSchema, update: resourceUpdateSchema },
  { key: "pages", path: "/admin/pages", update: pageUpdateSchema, identifier: "slug", delete: false },
  { key: "tags", detail: false, path: "/admin/tags", create: tagsCreate, update: tagsUpdate },
  { key: "segments", path: "/admin/segments", create: segmentsCreate, update: segmentsUpdate },
  { key: "contacts", path: "/admin/contacts", create: contactsCreate, update: contactsUpdate },
  { key: "members", detail: false, path: "/admin/members", create: membersCreate, update: membersUpdate },
  { key: "forms", path: "/admin/forms-v2", create: formSchema, update: formSchema.partial(), method: "PATCH" },
  { key: "events", path: "/admin/events", create: eventSchema, update: eventSchema.partial(), method: "PATCH" },
  { key: "sequences", path: "/admin/sequences", create: sequenceSchema, update: sequenceSchema.partial(), method: "PATCH" },
  { key: "assessments", path: "/admin/assessments", create: assessmentSchema, update: assessmentSchema.partial(), method: "PATCH" },
  { key: "automations", path: "/admin/automations", create: automationSchema, update: automationSchema.partial(), method: "PATCH" },
  // Prices and discounts: every write is a destructive card (tap to approve).
  { key: "offers", path: "/admin/offers", create: offerCreateSchema, update: offerUpdateSchema },
  // The coupon screen's on/off switch is a one-field update; anything else is the full shape, so an omitted field never clears a rule.
  { key: "coupons", detail: false, path: "/admin/sales/coupons", create: couponCreateSchema, update: z.union([z.object({ active: z.boolean() }).strict(), couponUpdateSchema]) },
  { key: "retreats", path: "/admin/retreats", update: retreatUpdateSchema, delete: false },
  { key: "redirects", detail: false, path: "/admin/redirects", create: redirectSchema, update: redirectUpdateSchema },
];

/**
 * Admin screens that are read-only to the assistant (lists, reports, logs).
 * `admin_operation_catalog` can read these but no write is ever prepared for them.
 */
export const ADMIN_READ_ONLY: { key: string; path: string }[] = [
  { key: "leads", path: "/admin/leads" },
  { key: "payments", path: "/admin/sales/payments" },
  { key: "subscriptions", path: "/admin/sales/subscriptions" },
  { key: "plans", path: "/admin/sales/plans" },
  { key: "invoices", path: "/admin/sales/invoices" },
  { key: "revenue", path: "/admin/sales/revenue" },
  { key: "dashboard", path: "/admin/dashboard" },
  { key: "website-text", path: "/admin/site-text" },
  { key: "media", path: "/admin/media" },
];

/** One to three lowercase path segments under /admin; never a query, never `..`. */
export const ADMIN_PATH = /^\/admin(?:\/[a-z0-9-]+){1,2}$/;

export function adminCatalog(resource?: string, action?: string) {
  if (!resource) return { resources: ADMIN_RESOURCES.map(({ key }) => key), readOnly: ADMIN_READ_ONLY.map(({ key }) => key), instructions: "Choose a resource and action create/update/delete to get its exact request schema. Read existing records before proposing an update or deletion. Uploads, credentials, billing/refunds and actions absent from this catalog must be completed in their own screen." };
  const readOnly = ADMIN_READ_ONLY.find(({ key }) => key === resource);
  if (readOnly) return { resource: readOnly.key, readPath: readOnly.path, detail: false, identifier: "id", operations: [] };
  const entry = ADMIN_RESOURCES.find(({ key }) => key === resource);
  if (!entry) throw new Error("Unknown admin resource.");
  const schema = action === "create" ? entry.create : action === "delete" ? undefined : entry.update;
  return {
    resource: entry.key,
    ...(action ? { action } : {}),
    readPath: entry.path,
    detail: entry.detail !== false,
    identifier: entry.identifier ?? "id",
    operations: [...(entry.create ? ["create"] : []), ...(entry.update ? ["update"] : []), ...(entry.delete === false ? [] : ["delete"])],
    ...(schema ? { schema: z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) } : {}),
  };
}

export function prepareAdminOperation(input: { resource: string; action: "create" | "update" | "delete"; id?: string; body?: Record<string, unknown> }) {
  const entry = ADMIN_RESOURCES.find(({ key }) => key === input.resource);
  if (!entry) throw new Error("Unknown admin resource.");
  if (input.action === "delete" && entry.delete === false) throw new Error("Deletion is unavailable for this resource.");
  let path = entry.path;
  if (input.action !== "create") {
    const id = input.id ?? "";
    if (!(entry.identifier === "slug" ? /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/ : /^[1-9][0-9]*$/).test(id)) throw new Error("Read the existing record and provide its exact identifier.");
    path += `/${encodeURIComponent(id)}`;
  }
  const schema = input.action === "create" ? entry.create : entry.update;
  if (input.action === "create" && !schema) throw new Error("Creation is unavailable for this resource.");
  if (input.action === "update" && !schema) throw new Error("Editing is unavailable for this resource.");
  const body = input.action === "delete" ? undefined : schema!.parse(input.body ?? {});
  return { resource: entry.key, action: input.action, ...(input.action === "create" ? {} : { id: input.id }), path, method: input.action === "create" ? "POST" : input.action === "delete" ? "DELETE" : entry.method ?? "PUT", body };
}
