import { Router } from "express";
import { z } from "zod";
import { pool } from "../../db/pool";
import { rowToCamel, rowsToCamel } from "../../utils/case";
import { asyncHandler } from "../../utils/asyncHandler";
import { badRequest, notFound } from "../../utils/httpError";
import { recordAdminAction } from "../../services/adminAudit";
import { applyTags, normaliseSlugs, recordActivity, removeTags } from "../../services/contacts";
import {
  CONTACT_ACCOUNT_SQL,
  CONTACT_UNCONFIRMED_SQL,
  confirmContactListAsAdmin,
  confirmMemberEmailAsAdmin,
  confirmationForContact,
  sendMemberVerificationEmail,
} from "../../services/emailConfirmation";
import { MAILABLE_CONTACT_SQL } from "../../services/audience";
import { REPORTABLE_ORDER } from "../../services/reports/orderExclusion";
import { dispatchEvent } from "../../services/webhooksOut";
import { publishDomainEvent } from "../../services/domainEvents";
import { requirePermission } from "../../services/permissions";
import { enrollContact } from "../../services/sequences";
import { grantOfferAccess } from "../../services/access";
import { compileSegment } from "../../services/segments";
import {
  BUILT_IN_SEGMENTS,
  CONTACT_SORTS,
  CONTACT_SORT_KEYS,
  DATE_PRESETS,
  DAY_CHOICES,
  DEFAULT_CONTACT_SORT,
  DEFAULT_FIELDS,
  EMAIL_MARKETING_STATUSES,
  EMAIL_STATUS_WORDS,
  ENGAGEMENT_DAY_CHOICES,
  NOT_INTERNAL_SQL,
  SEGMENT_PATTERN,
  SORT_PARAM_VALUES,
  TEAM_SEGMENT,
  buildScopeClauses,
  filterCatalog,
  likePattern,
  parseFilterRows,
  savedSegmentId,
  sortSql,
  type FilterRow,
} from "../../services/contactFilters";
import { lifecycleEventType, lifecycleHeadline, LIFECYCLE_EVENT_TYPES } from "../../services/contactLifecycle";
import { siteTimeZone } from "../../services/siteTime";

/**
 * Contacts — the one list of people, mounted at /admin/contacts.
 *
 * Everything the owner does to an audience happens here: find somebody, see
 * everything they have ever done, tag them, import a spreadsheet, export one,
 * and merge the two rows that turn out to be the same person.
 */
export const adminContactsRouter = Router();
const requireManage = requirePermission("contacts.manage");

/**
 * Every email-marketing state, including `never_subscribed` (migration 075),
 * which Kajabi shows for people who never agreed to marketing and which no
 * sending gate will mail. One list, from services/contactFilters.ts, so the
 * filters, the status query and the update route cannot disagree.
 */
const EMAIL_STATUSES = EMAIL_MARKETING_STATUSES as [string, ...string[]];

const CONTACT_COLUMNS = `c.id, c.email::text AS email, c.name, c.first_name, c.last_name,
       c.phone, c.timezone, c.email_marketing_status, c.opted_in_at, c.opted_out_at,
       c.consent_source, c.lifetime_value_cents, c.order_count, c.last_activity_at,
       c.last_ordered_at, c.source, c.custom_fields, c.notes, c.created_at, c.updated_at,
       -- A team or test account (migration 075): left out of the list and its
       -- counts, and badged on its own card so the owner can see why.
       c.is_internal,
       -- Kajabi's "Opt-in status": the marketing double opt-in, and only that.
       -- The account's own email verification is account_email_verified_at.
       c.opt_in_confirmed_at,
       -- The account behind this person, so no contact read can show a mailing
       -- list status without the confirmation state that goes with it. The two
       -- used to be separate reads on separate screens, which is how a member
       -- blocked from posting appeared on his own card as "Happy to hear from
       -- you".
       ${CONTACT_ACCOUNT_SQL}`;

/** The tags on a contact, as names and slugs, without a GROUP BY over the whole list. */
const CONTACT_TAGS = `COALESCE((SELECT json_agg(json_build_object('slug', t.slug::text, 'name', t.name, 'colour', t.colour)
                                  ORDER BY t.name)
                                 FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id
                                WHERE ct.contact_id = c.id), '[]'::json) AS tags`;

// Prefer an explicit CRM link; legacy accounts may only match by email.
const CONTACT_COMMUNITY_MEMBER_SQL = `m.contact_id = c.id OR (m.contact_id IS NULL AND m.email = c.email)`;
const CONTACT_COMMUNITIES = `COALESCE((
  SELECT json_agg(json_build_object(
    'id', cm.id, 'communityId', co.id, 'name', co.name, 'role', cm.role,
    'joinedAt', cm.joined_at, 'banned', cm.banned_at IS NOT NULL,
    'memberActive', m.status = 'active'
  ) ORDER BY co.name, cm.id)
  FROM members m JOIN community_memberships cm ON cm.member_id = m.id
  JOIN communities co ON co.id = cm.community_id
  WHERE ${CONTACT_COMMUNITY_MEMBER_SQL}
), '[]'::json) AS communities`;

const idSchema = z.coerce.number().int().positive();

function parseId(raw: string, label = "contact"): number {
  const parsed = idSchema.safeParse(raw);
  if (!parsed.success) throw badRequest(`Invalid ${label} id`);
  return parsed.data;
}

interface ContactFilters {
  q?: string;
  tag?: string;
  status?: string;
  untagged?: boolean;
  community?: boolean;
  audience?: "new" | "subscribed" | "new_subscriber" | "customer" | "new_customer";
  optOut?: "manual" | "self";
  engagement?: "healthy" | "passive" | "unengaged" | "inactive";
  /**
   * Kajabi's Segments menu (services/contactFilters.ts): a built-in segment,
   * `saved-<id>`, or `team`. Absent means All Contacts — which, like every
   * segment but `team`, leaves the team and test accounts out.
   */
  segment?: string;
  /** Kajabi's "Filtering by:" rows, already parsed; they AND together. */
  rows?: FilterRow[];
  /** The saved segment's compiled predicate, when `segment` names one. */
  saved?: { where: string; params: unknown[] } | null;
  /** The site's zone, for the filters that cut calendar days. */
  timeZone?: string;
}

const LAST_ENGAGED_SQL = `GREATEST(
  COALESCE((SELECT MAX(m.first_clicked_at) FROM email_messages m WHERE m.contact_id = c.id), '-infinity'::timestamptz),
  COALESCE((SELECT MAX(m.first_opened_at)  FROM email_messages m WHERE m.contact_id = c.id), '-infinity'::timestamptz),
  COALESCE(c.opted_in_at, c.created_at)
)`;

/** The WHERE clause and its parameters. Exported so the shape can be tested without a database. */
export function buildFilters(filters: ContactFilters): { where: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters.q) {
    params.push(likePattern(filters.q.toLowerCase()));
    clauses.push(
      `(lower(c.email::text) LIKE $${params.length}
         OR lower(c.name) LIKE $${params.length}
         OR lower(c.phone) LIKE $${params.length})`
    );
  }

  if (filters.tag) {
    params.push(filters.tag);
    clauses.push(
      `EXISTS (SELECT 1 FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id
                WHERE ct.contact_id = c.id AND t.slug = $${params.length}::citext)`
    );
  }

  if (filters.status) {
    /*
     * "Hasn't confirmed yet" reads BOTH confirmation stores.
     *
     * It used to be `email_marketing_status = 'unconfirmed'` alone, which is the
     * mailing list's double opt-in flag — so the filter reported "0 people"
     * while members sat blocked from posting because their ACCOUNT was never
     * confirmed. Two stores, one question; see services/emailConfirmation.ts.
     * Every other status is a fact about the address and stays exact.
     */
    if (filters.status === "unconfirmed") {
      clauses.push(CONTACT_UNCONFIRMED_SQL);
    } else {
      params.push(filters.status);
      clauses.push(`c.email_marketing_status = $${params.length}`);
    }
  }

  if (filters.community) {
    clauses.push(`EXISTS (SELECT 1 FROM members m
      JOIN community_memberships cm ON cm.member_id = m.id
      WHERE (${CONTACT_COMMUNITY_MEMBER_SQL}) AND cm.banned_at IS NULL AND m.status = 'active')`);
  }

  if (filters.untagged) {
    clauses.push(`NOT EXISTS (SELECT 1 FROM contact_tags ct WHERE ct.contact_id = c.id)`);
  }

  if (filters.audience === "new") clauses.push(`c.created_at >= now() - interval '30 days'`);
  if (filters.audience === "subscribed") clauses.push(MAILABLE_CONTACT_SQL);
  if (filters.audience === "new_subscriber") {
    clauses.push(MAILABLE_CONTACT_SQL, `c.opted_in_at >= now() - interval '30 days'`);
  }
  if (filters.audience === "customer") clauses.push(`c.order_count > 0`);
  if (filters.audience === "new_customer") {
    clauses.push(`c.order_count > 0`, `c.last_ordered_at >= now() - interval '30 days'`);
  }

  if (filters.optOut === "manual") {
    clauses.push(`c.email_marketing_status = 'opted_out'`, `c.consent_source IN ('admin','manual')`);
  }
  if (filters.optOut === "self") {
    clauses.push(`c.email_marketing_status = 'opted_out'`, `c.consent_source NOT IN ('admin','manual')`);
  }

  if (filters.engagement) {
    clauses.push(MAILABLE_CONTACT_SQL);
    const age = LAST_ENGAGED_SQL;
    if (filters.engagement === "healthy") clauses.push(`${age} >= now() - interval '90 days'`);
    if (filters.engagement === "passive") {
      clauses.push(`${age} < now() - interval '90 days'`, `${age} >= now() - interval '180 days'`);
    }
    if (filters.engagement === "unengaged") {
      clauses.push(`${age} < now() - interval '180 days'`, `${age} >= now() - interval '270 days'`);
    }
    if (filters.engagement === "inactive") clauses.push(`${age} < now() - interval '270 days'`);
  }

  // Last, so the segment and filter rows bind after everything above. Always
  // present: team and test accounts stay out of every list and count unless
  // the "Team & test accounts" segment is what was asked for.
  clauses.push(
    ...buildScopeClauses(
      {
        segment: filters.segment,
        rows: filters.rows,
        saved: filters.saved,
        timeZone: filters.timeZone ?? "America/Los_Angeles",
      },
      params,
    ),
  );

  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

const listQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  tag: z.string().trim().max(80).optional(),
  status: z.enum(EMAIL_STATUSES).optional(),
  community: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  untagged: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  audience: z.enum(["new", "subscribed", "new_subscriber", "customer", "new_customer"]).optional(),
  optOut: z.enum(["manual", "self"]).optional(),
  engagement: z.enum(["healthy", "passive", "unengaged", "inactive"]).optional(),
  segment: z.string().regex(SEGMENT_PATTERN).optional(),
  /** Kajabi-style filter rows, as the JSON array the screen keeps in its address bar. */
  filters: z.string().max(12_000).optional(),
  // Kajabi's ten sorts, plus the words the list used before, so an old link
  // still sorts. The default is Kajabi's: newest added first.
  sort: z.enum(SORT_PARAM_VALUES).default(DEFAULT_CONTACT_SORT),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

type ListQuery = z.infer<typeof listQuerySchema>;

/**
 * The list's filters with the parts that need the database filled in: the
 * filter rows parsed, the site's zone, and a saved segment's rules compiled.
 *
 * A saved segment is compiled by services/segments.ts, the same compiler the
 * broadcasts use, so "send to this segment" and "show me this segment" can
 * never mean two different sets of people.
 */
async function resolveFilters(
  query: Omit<Partial<ListQuery>, "filters" | "sort" | "page" | "limit"> & { filters?: string },
): Promise<ContactFilters> {
  const { filters: rawRows, ...rest } = query;
  const rows = parseFilterRows(rawRows);
  const savedId = savedSegmentId(rest.segment);
  let saved: ContactFilters["saved"] = null;
  if (savedId !== null) {
    const found = await pool.query<{ definition: unknown }>(`SELECT definition FROM segments WHERE id = $1`, [savedId]);
    if (!found.rows[0]) throw notFound("That segment no longer exists");
    saved = compileSegment(found.rows[0].definition);
  }
  return { ...rest, rows, saved, timeZone: await siteTimeZone() };
}

/**
 * List health, computed from the same contact and delivery facts the sender
 * uses. It is live rather than a second denormalised counter, so every tile and
 * the People list agree immediately after an opt-out, bounce or purchase.
 */
adminContactsRouter.get(
  "/insights",
  asyncHandler(async (_req, res) => {
    const [summary, engagement] = await Promise.all([
      pool.query<{
        contacts: number;
        new_contacts: number;
        subscribed: number;
        new_subscribers: number;
        customers: number;
        new_customers: number;
        manually_unsubscribed: number;
        opted_out: number;
        bounced: number;
        complained: number;
        never_subscribed: number;
        never_opted_in: number;
      }>(
        `SELECT COUNT(*)::int AS contacts,
                COUNT(*) FILTER (WHERE c.created_at >= now() - INTERVAL '30 days')::int AS new_contacts,
                COUNT(*) FILTER (WHERE ${MAILABLE_CONTACT_SQL})::int AS subscribed,
                COUNT(*) FILTER (WHERE ${MAILABLE_CONTACT_SQL}
                                   AND c.opted_in_at >= now() - INTERVAL '30 days')::int AS new_subscribers,
                COUNT(*) FILTER (WHERE c.order_count > 0)::int AS customers,
                COUNT(*) FILTER (WHERE c.order_count > 0
                                   AND c.last_ordered_at >= now() - INTERVAL '30 days')::int AS new_customers,
                COUNT(*) FILTER (WHERE c.email_marketing_status = 'opted_out'
                                   AND c.consent_source IN ('admin','manual'))::int AS manually_unsubscribed,
                COUNT(*) FILTER (WHERE c.email_marketing_status = 'opted_out'
                                   AND c.consent_source NOT IN ('admin','manual'))::int AS opted_out,
                COUNT(*) FILTER (WHERE c.email_marketing_status = 'bounced')::int AS bounced,
                COUNT(*) FILTER (WHERE c.email_marketing_status = 'complained')::int AS complained,
                -- Kajabi's "Never subscribed" (migration 075). Not to be read
                -- as the older never_subscribed column below, which — despite
                -- its name — counts people who haven't CONFIRMED.
                COUNT(*) FILTER (WHERE c.email_marketing_status = 'never_subscribed')::int AS never_opted_in,
                -- The same predicate the People filter this tile links to
                -- uses, or the tile and the list it opens disagree.
                COUNT(*) FILTER (WHERE ${CONTACT_UNCONFIRMED_SQL})::int AS never_subscribed
           FROM contacts c
          -- Team and test accounts are not part of her audience (migration
          -- 075), so no tile counts them — the same 415 the list shows.
          WHERE ${NOT_INTERNAL_SQL}`,
      ),
      pool.query<{ healthy: number; passive: number; unengaged: number; inactive: number }>(
        `WITH last_touch AS (
           SELECT c.id,
                  GREATEST(
                    COALESCE(MAX(m.first_clicked_at), '-infinity'::timestamptz),
                    COALESCE(MAX(m.first_opened_at), '-infinity'::timestamptz),
                    COALESCE(c.opted_in_at, c.created_at)
                  ) AS engaged_at
             FROM contacts c
             LEFT JOIN email_messages m ON m.contact_id = c.id
            WHERE ${MAILABLE_CONTACT_SQL} AND ${NOT_INTERNAL_SQL}
            GROUP BY c.id, c.opted_in_at, c.created_at
         )
         SELECT COUNT(*) FILTER (WHERE engaged_at >= now() - INTERVAL '90 days')::int AS healthy,
                COUNT(*) FILTER (WHERE engaged_at < now() - INTERVAL '90 days'
                                  AND engaged_at >= now() - INTERVAL '180 days')::int AS passive,
                COUNT(*) FILTER (WHERE engaged_at < now() - INTERVAL '180 days'
                                  AND engaged_at >= now() - INTERVAL '270 days')::int AS unengaged,
                COUNT(*) FILTER (WHERE engaged_at < now() - INTERVAL '270 days')::int AS inactive
           FROM last_touch`,
      ),
    ]);

    res.json({ ...rowToCamel(summary.rows[0]), engagement: rowToCamel(engagement.rows[0]) });
  }),
);

/**
 * GET /site-time — the zone the admin shows dates in (QA sheet row 24).
 *
 * Its own tiny read rather than a field on the list, because the quick view,
 * the profile and any other admin screen format dates too, and they should all
 * get the same answer from one place (frontend pages/admin/ui/siteTime.ts).
 */
adminContactsRouter.get(
  "/site-time",
  asyncHandler(async (_req, res) => {
    res.json({ timezone: await siteTimeZone() });
  }),
);

/** One choice in a filter's value box. `value` is what the filter row sends back. */
interface FilterChoice {
  value: string;
  label: string;
  /** A second, quieter line — "Only in Kajabi", a draft's status. */
  hint?: string;
}

function choicesById<T extends { id: number }>(
  rows: T[],
  label: (row: T) => string,
  hint?: (row: T) => string | undefined,
): FilterChoice[] {
  return rows.map((row) => ({ value: String(row.id), label: label(row), hint: hint?.(row) }));
}

/**
 * GET /filter-options — everything Kajabi's Segments menu, Filters panel and
 * Sort menu need, in one round trip.
 *
 * The categories and conditionals come from services/contactFilters.ts, the
 * same table that compiles them, so the screen can never offer a filter the
 * server would refuse. The value lists are her real data: her offers, forms,
 * tags, the custom fields her contacts actually carry.
 *
 * Offers and products also list the ones only her Kajabi import knows — the
 * titles on imported payments and in Kajabi's "Products" column that were
 * never rebuilt here — as `t:<title>`, because a tester comparing
 * "has access to Protect Your Practice Training" with Kajabi has no other way
 * to ask.
 */
adminContactsRouter.get(
  "/filter-options",
  asyncHandler(async (_req, res) => {
    const normalised = (expr: string) => `regexp_replace(lower(${expr}), '[^a-z0-9]+', '', 'g')`;
    const [
      saved,
      assessments,
      coupons,
      broadcasts,
      sequences,
      events,
      forms,
      newsletters,
      offers,
      kajabiOffers,
      products,
      kajabiProducts,
      tags,
      customFields,
    ] = await Promise.all([
      pool.query<{ id: number; name: string }>(`SELECT id, name FROM segments ORDER BY lower(name)`),
      pool.query<{ id: number; title: string }>(`SELECT id, title FROM assessments ORDER BY lower(title)`),
      pool.query<{ id: number; code: string; name: string }>(`SELECT id, code, name FROM coupons ORDER BY lower(code)`),
      // Only a broadcast that went out can have been received.
      pool.query<{ id: number; name: string; sent_at: Date | null }>(
        `SELECT id, name, sent_at FROM email_campaigns
          WHERE sent_at IS NOT NULL OR status IN ('sent', 'sending')
          ORDER BY sent_at DESC NULLS LAST, id DESC`,
      ),
      pool.query<{ id: number; name: string; status: string }>(`SELECT id, name, status FROM email_sequences ORDER BY lower(name)`),
      pool.query<{ id: number; title: string }>(`SELECT id, title FROM events ORDER BY starts_at DESC NULLS LAST, lower(title)`),
      pool.query<{ id: number; name: string }>(`SELECT id, name FROM forms ORDER BY lower(name)`),
      pool.query<{ id: number; name: string }>(`SELECT id, name FROM newsletters ORDER BY lower(name)`),
      pool.query<{ id: number; title: string; status: string }>(`SELECT id, title, status FROM offers ORDER BY lower(title)`),
      pool.query<{ title: string }>(
        `SELECT DISTINCT o.course_title AS title
           FROM orders o
          WHERE o.offer_id IS NULL AND o.course_title <> '' AND o.status = 'paid'
            AND NOT EXISTS (SELECT 1 FROM offers f WHERE ${normalised("f.title")} = ${normalised("o.course_title")})
          ORDER BY 1`,
      ),
      pool.query<{ id: number; title: string; status: string }>(`SELECT id, title, status FROM products ORDER BY lower(title)`),
      pool.query<{ title: string }>(
        `SELECT DISTINCT btrim(regexp_replace(kp.name, '\\s+archived\\s+\\d+\\s*$', '', 'i')) AS title
           FROM contacts c,
                unnest(string_to_array(COALESCE(c.custom_fields->>'Products', ''), ',')) AS kp(name)
          WHERE btrim(kp.name) <> ''
            AND NOT EXISTS (
              SELECT 1 FROM products p
               WHERE ${normalised("p.title")} = ${normalised("regexp_replace(kp.name, '\\s+archived\\s+\\d+\\s*$', '', 'i')")})
          ORDER BY 1`,
      ),
      pool.query<{ slug: string; name: string }>(`SELECT slug::text AS slug, name FROM tags ORDER BY lower(name)`),
      // The fields her contacts actually carry, most common first. Kajabi's
      // address columns are offered under Default Fields instead.
      pool.query<{ key: string; people: number }>(
        `SELECT key, COUNT(*)::int AS people
           FROM contacts c, jsonb_object_keys(c.custom_fields) AS key
          WHERE ${NOT_INTERNAL_SQL}
            AND key NOT IN ('Address', 'Address Line 2', 'City', 'State', 'Country', 'Zip Code')
          GROUP BY key
          ORDER BY people DESC, lower(key)`,
      ),
    ]);

    const kajabiOnly = (rows: { title: string }[]): FilterChoice[] =>
      rows.map((row) => ({ value: `t:${row.title}`, label: row.title, hint: "Only in Kajabi" }));
    const draftHint = (row: { status: string }) => (row.status === "published" ? undefined : row.status);

    const options: Record<string, FilterChoice[]> = {
      assessments: choicesById(assessments.rows, (row) => row.title),
      coupons: choicesById(coupons.rows, (row) => row.name || row.code, (row) => (row.name ? row.code : undefined)),
      broadcasts: choicesById(broadcasts.rows, (row) => row.name),
      sequences: choicesById(sequences.rows, (row) => row.name, draftHint),
      events: choicesById(events.rows, (row) => row.title),
      forms: choicesById(forms.rows, (row) => row.name),
      newsletters: choicesById(newsletters.rows, (row) => row.name),
      offers: [...choicesById(offers.rows, (row) => row.title, draftHint), ...kajabiOnly(kajabiOffers.rows)],
      products: [...choicesById(products.rows, (row) => row.title, draftHint), ...kajabiOnly(kajabiProducts.rows)],
      tags: tags.rows.map((row) => ({ value: row.slug, label: row.name })),
      customFields: customFields.rows.map((row) => ({ value: row.key, label: row.key, hint: `${row.people} ${row.people === 1 ? "person" : "people"}` })),
      defaultFields: Object.entries(DEFAULT_FIELDS).map(([value, field]) => ({ value, label: field.label })),
      statuses: Object.entries(EMAIL_STATUS_WORDS).map(([value, label]) => ({ value, label })),
    };

    res.json({
      segments: [
        ...BUILT_IN_SEGMENTS.map((segment) => ({ key: segment.key, label: segment.label, kind: "built_in" })),
        ...saved.rows.map((segment) => ({ key: `saved-${segment.id}`, label: segment.name, kind: "saved" })),
        { key: TEAM_SEGMENT.key, label: TEAM_SEGMENT.label, kind: "team" },
      ],
      sorts: CONTACT_SORT_KEYS.map((key) => ({ key, label: CONTACT_SORTS[key].label })),
      defaultSort: DEFAULT_CONTACT_SORT,
      categories: filterCatalog(),
      options,
      days: DAY_CHOICES,
      engagementDays: ENGAGEMENT_DAY_CHOICES,
      datePresets: DATE_PRESETS,
      eventTypes: LIFECYCLE_EVENT_TYPES,
    });
  }),
);

adminContactsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) throw badRequest("Invalid query", parsed.error.flatten());
    const { sort, page, limit, ...query } = parsed.data;

    const { where, params } = buildFilters(await resolveFilters(query));

    const [items, total] = await Promise.all([
      pool.query(
        `SELECT ${CONTACT_COLUMNS}, ${CONTACT_TAGS}, ${CONTACT_COMMUNITIES}
           FROM contacts c
           ${where}
          ORDER BY ${sortSql(sort)}
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit]
      ),
      pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM contacts c ${where}`,
        params
      ),
    ]);

    res.json({
      items: rowsToCamel(items.rows),
      total: total.rows[0]?.count ?? 0,
      page,
      pageSize: limit,
    });
  })
);

/**
 * Escapes one CSV field, against two separate problems.
 *
 * The first is CSV syntax: quote every field and double any quote inside it, so
 * a comma or a newline in a name cannot shift the remaining columns.
 *
 * The second is that Excel and Sheets treat a leading =, +, - or @ as the start
 * of a formula, so a contact whose name is `=HYPERLINK("http://evil","hi")` is
 * shipping code that runs when the file is opened — and a contact name is
 * whatever a stranger typed into a public form. The apostrophe forces the cell
 * to be read as text and is not part of the value. Tab and carriage return lead
 * the same way in some locales, so they are covered too.
 */
function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const guarded = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

const CSV_HEADERS = [
  "Email",
  "First name",
  "Last name",
  "Full name",
  "Phone",
  "Email subscription",
  "Tags",
  "Total spent",
  "Purchases",
  "Last active",
  "Added",
];

/**
 * Every filter the list understands, because the CSV is the list as a file.
 *
 * `z.object` strips what it was not told about, so a key missing here is not a
 * rejected request — it is a filter silently dropped. The People screen sends
 * the whole filter set on the Export link, so picking only four of them meant
 * "Community members only", the audience presets and the three insight tiles
 * (unsubscribed, bounced, unengaged) all exported the entire contact list
 * instead of the rows on screen.
 */
export const exportQuerySchema = listQuerySchema.pick({
  q: true,
  tag: true,
  status: true,
  untagged: true,
  community: true,
  audience: true,
  optOut: true,
  engagement: true,
  // The Kajabi-style segment and filter rows are on the Export link too;
  // leaving them out here would export everybody while the screen shows a
  // segment.
  segment: true,
  filters: true,
});

interface ExportRow {
  email: string;
  name: string;
  first_name: string;
  last_name: string;
  phone: string;
  email_marketing_status: string;
  tag_names: string[];
  lifetime_value_cents: number;
  order_count: number;
  last_activity_at: string | null;
  created_at: string;
}

/** Registered ahead of /:id and distinct from it by shape, so it is never read as an id. */
adminContactsRouter.get(
  "/export.csv",
  asyncHandler(async (req, res) => {
    const parsed = exportQuerySchema.safeParse(req.query);
    if (!parsed.success) throw badRequest("Invalid query", parsed.error.flatten());

    const { where, params } = buildFilters(await resolveFilters(parsed.data));
    const result = await pool.query<ExportRow>(
      `SELECT c.email::text AS email, c.name, c.first_name, c.last_name, c.phone,
              c.email_marketing_status, c.lifetime_value_cents, c.order_count,
              c.last_activity_at, c.created_at,
              COALESCE((SELECT array_agg(t.name ORDER BY t.name)
                          FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id
                         WHERE ct.contact_id = c.id), '{}') AS tag_names
         FROM contacts c
         ${where}
        ORDER BY c.created_at DESC`,
      params
    );

    const lines = [CSV_HEADERS.map(csvCell).join(",")];
    for (const row of result.rows) {
      lines.push(
        [
          row.email,
          row.first_name,
          row.last_name,
          row.name,
          row.phone,
          row.email_marketing_status,
          row.tag_names.join(", "),
          // Dollars, not the integer of cents the database keeps — the file is
          // opened in a spreadsheet by somebody who thinks in money.
          (row.lifetime_value_cents / 100).toFixed(2),
          row.order_count,
          row.last_activity_at ?? "",
          row.created_at,
        ]
          .map(csvCell)
          .join(",")
      );
    }

    await recordAdminAction({
      req,
      action: "contact.export_csv",
      entityType: "contact",
      entityId: "",
      after: { rows: result.rows.length },
    });

    const filename = `contacts-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    // The BOM is for Excel, which otherwise reads the file in the local ANSI
    // codepage and turns every accented name into mojibake.
    res.send(`\uFEFF${lines.join("\r\n")}\r\n`);
  })
);

/**
 * Card details are refused on the server whatever the import screen sends:
 * Kajabi's export still carries "Credit Card Number", "Expiration" and "CW"
 * columns from an old payment form, and this table must never hold them.
 */
const REFUSED_FIELD = /credit\s*card|card\s*number|\bcvv\b|\bcvc\b|\bcw\b|expiration|security\s*code/i;

/** A 13–19 digit run that passes the Luhn check reads as a card number, not an answer. */
function looksLikeCardNumber(value: string): boolean {
  const digits = value.replace(/[\s-]/g, "");
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * Kajabi writes `2024-05-06 18:01:32 -0700`; spreadsheets write ISO or a bare
 * date. Anything that doesn't read as a real moment is left as custom text
 * rather than guessed at.
 */
function importDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const kajabi = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*([+-]\d{2}):?(\d{2})$/.exec(raw.trim());
  const iso = kajabi ? `${kajabi[1]}T${kajabi[2]}${kajabi[3]}:${kajabi[4]}` : raw.trim();
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  // Nothing real predates the internet or arrives from the future.
  if (at.getFullYear() < 1995 || at.getTime() > Date.now() + 86_400_000) return null;
  return at;
}

/** Kajabi appends "archived 1785129457" to a product it has since retired. */
function productName(raw: string): string {
  return raw.replace(/\s+archived\s+\d+\s*$/i, "").trim();
}

const importRowSchema = z.object({
  email: z.string().trim().email().max(320),
  name: z.string().trim().max(200).optional(),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(60).optional(),
  source: z.string().trim().max(80).optional(),
  /** Tags on the row itself, comma-separated the way a spreadsheet holds them. */
  tags: z.string().trim().max(2000).optional(),
  /** What they bought in the old system, comma-separated. */
  products: z.string().trim().max(2000).optional(),
  createdAt: z.string().trim().max(40).optional(),
  lastActivityAt: z.string().trim().max(40).optional(),
  /** Every other column of the file, keyed by its heading. */
  customFields: z
    .record(z.string().trim().min(1).max(600), z.string().max(10_000))
    .refine((fields) => Object.keys(fields).length <= 150, "Too many columns on this line")
    .optional(),
});

// Rows are validated one at a time rather than as a typed array, because the
// point of the answer is to say *which* rows were rejected and why. A schema
// over the whole array fails the entire spreadsheet on one bad address.
const importSchema = z.object({
  rows: z.array(z.unknown()).max(5000),
  /** Applied to every row in the file — "everyone on this list is a retreat lead". */
  tagSlugs: z.array(z.string().max(80)).max(20).default([]),
});

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "We couldn't read this line";
  return issue.path.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message;
}

/**
 * POST /import
 *
 * Deliberately not one transaction. A spreadsheet exported from the old system
 * will have a handful of malformed addresses in it, and throwing away 4,900 good
 * rows because of them helps nobody — every row that can be applied is applied,
 * and the rest come back itemised so they can be fixed and re-sent. Re-sending
 * the whole file is safe: an already-imported row becomes an update.
 */
adminContactsRouter.post(
  "/import",
  asyncHandler(async (req, res) => {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());

    const fileTags = normaliseSlugs(parsed.data.tagSlugs);

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: { row: number; email?: string; message: string }[] = [];
    const seen = new Set<string>();

    for (const [index, raw] of parsed.data.rows.entries()) {
      const rowNumber = index + 1;
      const row = importRowSchema.safeParse(raw);
      if (!row.success) {
        skipped += 1;
        errors.push({ row: rowNumber, message: firstIssue(row.error) });
        continue;
      }

      // Two lines for the same person would otherwise be reported as one created
      // and one updated, which reads as the file having imported cleanly.
      const email = row.data.email.toLowerCase();
      if (seen.has(email)) {
        skipped += 1;
        errors.push({ row: rowNumber, email, message: "Already on an earlier line of this file" });
        continue;
      }
      seen.add(email);

      const first = row.data.firstName ?? "";
      const last = row.data.lastName ?? "";
      const name = row.data.name ?? `${first} ${last}`.trim();

      const customFields: Record<string, string> = {};
      for (const [key, value] of Object.entries(row.data.customFields ?? {})) {
        const text = value.trim();
        if (!text || REFUSED_FIELD.test(key) || looksLikeCardNumber(text)) continue;
        customFields[key] = text;
      }
      // The field keeps the file's own wording, "archived" marker and all; the
      // tags use the product's plain name so they match the catalogue.
      const listed = (row.data.products ?? "").split(",").map((product) => product.trim()).filter(Boolean);
      const products = [...new Set(listed.map(productName).filter(Boolean))];
      if (listed.length) customFields.Products = listed.join(", ");
      // A date that didn't parse is still what the file said, so it is kept.
      const createdAt = importDate(row.data.createdAt);
      if (row.data.createdAt && !createdAt) customFields["Created At"] = row.data.createdAt;
      const lastActivityAt = importDate(row.data.lastActivityAt);
      if (row.data.lastActivityAt && !lastActivityAt) customFields["Last Activity"] = row.data.lastActivityAt;

      try {
        // `xmax = 0` is true only for a tuple this statement inserted, which is
        // the one way to tell a create from an update inside a single upsert.
        // The older join date wins on an update: the old system knew them first.
        const result = await pool.query<{ id: number; inserted: boolean }>(
          `INSERT INTO contacts AS c (email, name, first_name, last_name, phone, source, consent_source,
                                      custom_fields, created_at, last_activity_at)
           VALUES ($1, $2, $3, $4, $5, COALESCE(NULLIF($6, ''), 'import'), 'import',
                   $7::jsonb, COALESCE($8::timestamptz, now()), $9::timestamptz)
           ON CONFLICT (email) DO UPDATE
              SET name       = COALESCE(NULLIF(EXCLUDED.name, ''), c.name),
                  first_name = COALESCE(NULLIF(EXCLUDED.first_name, ''), c.first_name),
                  last_name  = COALESCE(NULLIF(EXCLUDED.last_name, ''), c.last_name),
                  phone      = COALESCE(NULLIF(EXCLUDED.phone, ''), c.phone),
                  consent_source = COALESCE(NULLIF(c.consent_source, ''), EXCLUDED.consent_source),
                  -- Merged, not replaced: answers a form already gave must survive.
                  custom_fields  = c.custom_fields || EXCLUDED.custom_fields,
                  created_at     = LEAST(c.created_at, COALESCE($8::timestamptz, c.created_at)),
                  last_activity_at = GREATEST(c.last_activity_at, EXCLUDED.last_activity_at),
                  updated_at = now()
           RETURNING c.id, (xmax = 0) AS inserted`,
          [
            email,
            name,
            first,
            last,
            row.data.phone ?? "",
            row.data.source ?? "",
            JSON.stringify(customFields),
            createdAt?.toISOString() ?? null,
            lastActivityAt?.toISOString() ?? null,
          ]
        );

        const contact = result.rows[0];
        // Tags keep the names the file gave them. Left to `applyTags` they would
        // be rebuilt from the slug, and "[Purchased] PPP Leap Accelerator"
        // would come back as "Purchased Ppp Leap Accelerator".
        const named = [
          ...(row.data.tags ?? "").split(",").map((tag) => tag.trim()),
          ...products.map((product) => `Bought: ${product}`),
        ]
          .filter(Boolean)
          .map((tag) => ({ name: tag.slice(0, 120), slug: normaliseSlugs([tag])[0] }))
          .filter((tag): tag is { name: string; slug: string } => Boolean(tag.slug));
        if (named.length) {
          await pool.query(
            `INSERT INTO tags (name, slug)
             SELECT name, slug FROM unnest($1::text[], $2::citext[]) AS t(name, slug)
             ON CONFLICT (slug) DO NOTHING`,
            [named.map((tag) => tag.name), named.map((tag) => tag.slug)]
          );
        }
        const tags = [...new Set([...fileTags, ...named.map((tag) => tag.slug)])];
        if (tags.length) await applyTags(contact.id, tags, "import");

        if (contact.inserted) {
          created += 1;
          // Dated to when they joined the old system, where the file says: dated
          // now, it would mark all of them active today and bury the real
          // "last heard from" the file carries.
          await recordActivity({
            contactId: contact.id,
            kind: "imported",
            title: createdAt ? "Joined — brought over from a spreadsheet" : "Added from a spreadsheet",
            occurredAt: createdAt ?? undefined,
          });
          await publishDomainEvent("contact_created", {
            eventKey: `contact-created:${contact.id}`,
            contactId: contact.id,
            email,
            name,
            source: "import",
          });
        } else {
          updated += 1;
        }
      } catch (err) {
        // The database's own message can name constraints and columns; the
        // import screen gets a plain sentence and the detail goes to the log.
        console.error(`[contacts:import] row ${rowNumber} failed:`, err);
        skipped += 1;
        errors.push({ row: rowNumber, email, message: "We couldn't save this one" });
      }
    }

    await recordAdminAction({
      req,
      action: "contact.import",
      entityType: "contact",
      entityId: "",
      after: { created, updated, skipped, submitted: parsed.data.rows.length },
    });

    res.json({ created, updated, skipped, errors });
  })
);

const bulkTagSchema = z.object({
  contactIds: z.array(z.coerce.number().int().positive()).min(1).max(5000),
  tagSlugs: z.array(z.string().max(80)).min(1).max(20),
  action: z.enum(["add", "remove"]),
});

const bulkTargetsSchema = z.object({
  contactIds: z.array(z.coerce.number().int().positive()).min(1).max(5000),
});

adminContactsRouter.post(
  "/bulk/tags",
  requireManage,
  asyncHandler(async (req, res) => {
    const parsed = bulkTagSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const { contactIds, action } = parsed.data;
    const slugs = normaliseSlugs(parsed.data.tagSlugs);
    if (slugs.length === 0) throw badRequest("Choose at least one tag");

    const appliedBy = req.user?.email ?? "admin";
    let changed = 0;
    for (const contactId of new Set(contactIds)) {
      changed +=
        action === "add"
          ? await applyTags(contactId, slugs, appliedBy)
          : await removeTags(contactId, slugs);
    }

    await recordAdminAction({
      req,
      action: `contact.bulk_${action}_tags`,
      entityType: "contact",
      entityId: "",
      after: { contacts: contactIds.length, tags: slugs, changed },
    });

    res.json({ changed, contacts: contactIds.length });
  })
);

adminContactsRouter.post(
  "/bulk/sequence",
  requireManage,
  asyncHandler(async (req, res) => {
    const parsed = bulkTargetsSchema.extend({ sequenceId: z.coerce.number().int().positive() }).safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    let enrolled = 0;
    let alreadyEnrolled = 0;
    const blocked: { contactId: number; reason: string }[] = [];
    for (const contactId of new Set(parsed.data.contactIds)) {
      const result = await enrollContact(parsed.data.sequenceId, contactId, { reason: "Added by an administrator" });
      if (result.outcome === "enrolled") enrolled += 1;
      else if (result.outcome === "already_enrolled") alreadyEnrolled += 1;
      else blocked.push({ contactId, reason: result.reason });
    }
    await recordAdminAction({
      req,
      action: "contact.bulk_sequence",
      entityType: "contact",
      entityId: "",
      after: { sequenceId: parsed.data.sequenceId, enrolled, alreadyEnrolled, blocked: blocked.length },
    });
    res.json({ enrolled, alreadyEnrolled, blocked });
  }),
);

adminContactsRouter.post(
  "/bulk/offer",
  requireManage,
  // Handing out an offer is an offers change, whichever screen it starts from.
  // The single grant (`POST /admin/offers/:id/grant`) needs `offers.manage`, and
  // without the same gate here a marketing login — which holds contacts.manage
  // but not offers.manage — could give any course away free from the People list.
  requirePermission("offers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = bulkTargetsSchema.extend({ offerId: z.coerce.number().int().positive() }).safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const exists = await pool.query<{ title: string; products: number }>(
      `SELECT o.title, (SELECT COUNT(*)::int FROM offer_products op WHERE op.offer_id = o.id) AS products
         FROM offers o WHERE o.id = $1`,
      [parsed.data.offerId],
    );
    if (exists.rowCount === 0) throw notFound("Offer not found");
    // The same refusal the single grant gives. Without it every chosen person got
    // an account made and an "Offer access granted" line on their timeline for an
    // offer that gave them nothing.
    if ((exists.rows[0]?.products ?? 0) === 0) {
      throw badRequest(`"${exists.rows[0].title}" does not include any products yet, so there is nothing to give.`);
    }

    let granted = 0;
    for (const contactId of new Set(parsed.data.contactIds)) {
      const contact = await pool.query<{ email: string; name: string }>(
        `SELECT email::text AS email, name FROM contacts WHERE id = $1`,
        [contactId],
      );
      if (!contact.rows[0]) continue;
      const member = await pool.query<{ id: number }>(
        `INSERT INTO members (email, name, status, contact_id)
         VALUES ($1, $2, 'active', $3)
         ON CONFLICT (email) DO UPDATE
           SET contact_id = COALESCE(members.contact_id, EXCLUDED.contact_id), updated_at = now()
         RETURNING id`,
        [contact.rows[0].email, contact.rows[0].name, contactId],
      );
      // Access only. Handing an offer to a selection of people deliberately does
      // not start its emails; only a single grant does (QA row 211).
      const products = await grantOfferAccess({
        memberId: member.rows[0].id,
        offerId: parsed.data.offerId,
        source: "manual",
      });
      if (products.length === 0) continue;
      granted += 1;
      await recordActivity({
        contactId,
        kind: "offer_granted",
        title: "Offer access granted",
        subjectType: "offer",
        subjectId: String(parsed.data.offerId),
      });
    }
    await recordAdminAction({
      req,
      action: "contact.bulk_offer",
      entityType: "contact",
      entityId: "",
      after: { offerId: parsed.data.offerId, contacts: granted },
    });
    res.json({ granted });
  }),
);

adminContactsRouter.post(
  "/bulk/export.csv",
  asyncHandler(async (req, res) => {
    const parsed = bulkTargetsSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const ids = [...new Set(parsed.data.contactIds)];
    const result = await pool.query<ExportRow>(
      `SELECT c.email::text AS email, c.name, c.first_name, c.last_name, c.phone,
              c.email_marketing_status, c.lifetime_value_cents, c.order_count,
              c.last_activity_at, c.created_at,
              COALESCE((SELECT array_agg(t.name ORDER BY t.name)
                          FROM contact_tags ct JOIN tags t ON t.id = ct.tag_id
                         WHERE ct.contact_id = c.id), '{}') AS tag_names
         FROM contacts c WHERE c.id = ANY($1::int[]) ORDER BY c.created_at DESC`,
      [ids],
    );
    const lines = [CSV_HEADERS.map(csvCell).join(",")];
    for (const row of result.rows) {
      lines.push([row.email, row.first_name, row.last_name, row.name, row.phone,
        row.email_marketing_status, row.tag_names.join(", "),
        (row.lifetime_value_cents / 100).toFixed(2), row.order_count,
        row.last_activity_at ?? "", row.created_at].map(csvCell).join(","));
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="selected-contacts-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(`\uFEFF${lines.join("\r\n")}\r\n`);
  }),
);

adminContactsRouter.post(
  "/bulk/delete",
  requireManage,
  asyncHandler(async (req, res) => {
    const parsed = bulkTargetsSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const ids = [...new Set(parsed.data.contactIds)];
    await pool.query(
      `DELETE FROM webhook_deliveries
        WHERE payload->>'contactId' = ANY($1::text[])
           OR payload->'contact'->>'id' = ANY($1::text[])`,
      [ids.map(String)],
    );
    const deleted = await pool.query(`DELETE FROM contacts WHERE id = ANY($1::int[])`, [ids]);
    await recordAdminAction({
      req,
      action: "contact.bulk_delete",
      entityType: "contact",
      entityId: "",
      before: { contactIds: ids },
      after: { deleted: deleted.rowCount ?? 0 },
    });
    res.json({ deleted: deleted.rowCount ?? 0 });
  }),
);

/**
 * The tables whose `contact_id` has to follow the survivor of a merge.
 *
 * Every `ON DELETE SET NULL` reference to contacts belongs here. One left out is
 * not an error — deleting the duplicate quietly nulls the link — so its form
 * replies, coaching sessions and uploaded files stop showing on the survivor's
 * card and drop out of their data export. The two tables with a unique key on
 * `contact_id` (sequence_subscriptions, contact_email_preferences) are handled
 * separately below.
 */
export const MERGEABLE_TABLES = [
  "leads",
  "subscribers",
  "members",
  "orders",
  "email_messages",
  "email_sends",
  "automation_runs",
  "form_submissions",
  "assessment_attempts",
  "event_registrations",
  "coaching_sessions",
  "media_assets",
  "affiliates",
  // Kajabi-style purchases (migration 076): a purchase is the person's, and
  // must follow them into the survivor like the orders under it do.
  "purchases",
  // Row 171 (migration 150): lesson-reminder / replay sends from Analytics →
  // Engagement follow the person, so the survivor's card keeps them.
  "engagement_sends",
  // 22-Nov (migrations 214/215/219): founding-seat claims, Club bonus windows and
  // retreat alumni answers belong to the person (none is unique on contact_id).
  "lounge_seats",
  "club_bonus_windows",
  "retreat_feedback",
  "retreat_interest",
  // Dec 2026 (migration 244): the person's tracked visits and the conversions
  // credited to them follow the survivor (neither is unique on contact_id).
  "traffic_visitors",
  "traffic_conversions",
] as const;

const mergeSchema = z.object({
  /** The row that survives. Its details win wherever both have one. */
  keepId: z.coerce.number().int().positive(),
  mergeId: z.coerce.number().int().positive(),
});

/**
 * POST /merge — two rows turn out to be the same person.
 *
 * Everything pointing at the duplicate is moved onto the survivor before the
 * duplicate is deleted, because `ON DELETE CASCADE` would otherwise take the
 * duplicate's history with it and the merge would read as data loss.
 *
 * Two rules are load-bearing and are not "keep the newer value":
 *
 *  - Sending permission is the strictest of the two. If either row says opted
 *    out, bounced or complained, the survivor keeps that. A merge is not
 *    consent, and the one direction this must never move is back towards
 *    "we may email them".
 *  - Money is summed, not taken from one side. Both rows really did buy things.
 */
adminContactsRouter.post(
  "/merge",
  asyncHandler(async (req, res) => {
    const parsed = mergeSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const { keepId, mergeId } = parsed.data;
    if (keepId === mergeId) throw badRequest("Those are the same person");

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Locked in a fixed order so two merges touching the same pair cannot
      // deadlock against each other.
      const rows = await client.query<{ id: number; email: string; email_marketing_status: string }>(
        `SELECT id, email::text AS email, email_marketing_status
           FROM contacts WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
        [[keepId, mergeId]]
      );
      if (rows.rows.length !== 2) throw notFound("Contact not found");

      const merge = rows.rows.find((row) => row.id === mergeId);
      if (!merge) throw notFound("Contact not found");

      // Fixed literals, not input: a table name cannot be a bind parameter, so
      // the only safe version of this loop is one whose contents are written here.
      for (const table of MERGEABLE_TABLES) {
        await client.query(`UPDATE ${table} SET contact_id = $1 WHERE contact_id = $2`, [
          keepId,
          mergeId,
        ]);
      }

      await client.query(`UPDATE contact_activity SET contact_id = $1 WHERE contact_id = $2`, [
        keepId,
        mergeId,
      ]);

      await client.query(
        `INSERT INTO contact_tags (contact_id, tag_id, applied_by, created_at)
         SELECT $1, tag_id, applied_by, created_at FROM contact_tags WHERE contact_id = $2
         ON CONFLICT (contact_id, tag_id) DO NOTHING`,
        [keepId, mergeId]
      );

      // A live sequence run is keyed (sequence, contact) and cannot simply move
      // onto a survivor already in that sequence; the survivor's own position is
      // the one to keep, and the duplicate's row goes with the duplicate.
      await client.query(
        `UPDATE sequence_subscriptions ss
            SET contact_id = $1
          WHERE ss.contact_id = $2
            AND NOT EXISTS (SELECT 1 FROM sequence_subscriptions other
                             WHERE other.contact_id = $1 AND other.sequence_id = ss.sequence_id)`,
        [keepId, mergeId]
      );

      // An unsubscribe on either row wins on every shared topic, for the same
      // reason the marketing status does.
      await client.query(
        `UPDATE contact_email_preferences keep
            SET subscribed = keep.subscribed AND dup.subscribed, updated_at = now()
           FROM contact_email_preferences dup
          WHERE keep.contact_id = $1 AND dup.contact_id = $2 AND keep.topic = dup.topic`,
        [keepId, mergeId]
      );
      await client.query(
        `UPDATE contact_email_preferences pref
            SET contact_id = $1
          WHERE pref.contact_id = $2
            AND NOT EXISTS (SELECT 1 FROM contact_email_preferences other
                             WHERE other.contact_id = $1 AND other.topic = pref.topic)`,
        [keepId, mergeId]
      );

      await client.query(
        `UPDATE contacts keep
            SET name       = COALESCE(NULLIF(keep.name, ''), dup.name),
                first_name = COALESCE(NULLIF(keep.first_name, ''), dup.first_name),
                last_name  = COALESCE(NULLIF(keep.last_name, ''), dup.last_name),
                phone      = COALESCE(NULLIF(keep.phone, ''), dup.phone),
                custom_fields = dup.custom_fields || keep.custom_fields,
                notes = TRIM(BOTH E'\n' FROM keep.notes || E'\n' || dup.notes),
                lifetime_value_cents = keep.lifetime_value_cents + dup.lifetime_value_cents,
                order_count = keep.order_count + dup.order_count,
                last_activity_at = GREATEST(keep.last_activity_at, dup.last_activity_at),
                last_ordered_at  = GREATEST(keep.last_ordered_at, dup.last_ordered_at),
                created_at = LEAST(keep.created_at, dup.created_at),
                email_marketing_status = CASE
                  WHEN 'complained' IN (keep.email_marketing_status, dup.email_marketing_status) THEN 'complained'
                  WHEN 'bounced'    IN (keep.email_marketing_status, dup.email_marketing_status) THEN 'bounced'
                  WHEN 'opted_out'  IN (keep.email_marketing_status, dup.email_marketing_status) THEN 'opted_out'
                  -- Never agreed to marketing: not sendable, so it beats both
                  -- states below it. A merge is not consent.
                  WHEN 'never_subscribed' IN (keep.email_marketing_status, dup.email_marketing_status) THEN 'never_subscribed'
                  WHEN 'unconfirmed' IN (keep.email_marketing_status, dup.email_marketing_status) THEN 'unconfirmed'
                  ELSE keep.email_marketing_status
                END,
                opted_out_at = COALESCE(keep.opted_out_at, dup.opted_out_at),
                opted_in_at  = LEAST(keep.opted_in_at, dup.opted_in_at),
                -- A confirmed opt-in on either card was a real confirmation.
                -- (is_internal stays the survivor's own: folding a test card
                -- into a real person must not hide the real person.)
                opt_in_confirmed_at = LEAST(keep.opt_in_confirmed_at, dup.opt_in_confirmed_at),
                updated_at = now()
           FROM contacts dup
          WHERE keep.id = $1 AND dup.id = $2`,
        [keepId, mergeId]
      );

      await client.query(`DELETE FROM contacts WHERE id = $1`, [mergeId]);

      await client.query(
        `INSERT INTO contact_activity (contact_id, kind, title, body)
         VALUES ($1, 'merged', 'Two records combined', $2)`,
        [keepId, `${merge.email} was merged into this person.`]
      );

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    await recordAdminAction({
      req,
      action: "contact.merge",
      entityType: "contact",
      entityId: keepId,
      before: { mergedId: mergeId },
    });

    const merged = await loadContact(keepId);
    res.json(rowToCamel(merged));
  })
);

export const createSchema = z.object({
  email: z.string().trim().email().max(320),
  name: z.string().trim().max(200).optional(),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(4000).optional(),
  source: z.string().trim().max(80).optional(),
  tagSlugs: z.array(z.string().max(80)).max(20).default([]),
});

adminContactsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const { email, phone = "", notes = "", source } = parsed.data;
    const first = parsed.data.firstName ?? "";
    const last = parsed.data.lastName ?? "";
    const name = parsed.data.name ?? `${first} ${last}`.trim();

    const result = await pool.query<{ id: number; inserted: boolean }>(
      `INSERT INTO contacts AS c (email, name, first_name, last_name, phone, notes, source)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE(NULLIF($7, ''), 'added by hand'))
       ON CONFLICT (email) DO UPDATE
          SET name       = COALESCE(NULLIF(EXCLUDED.name, ''), c.name),
              first_name = COALESCE(NULLIF(EXCLUDED.first_name, ''), c.first_name),
              last_name  = COALESCE(NULLIF(EXCLUDED.last_name, ''), c.last_name),
              phone      = COALESCE(NULLIF(EXCLUDED.phone, ''), c.phone),
              updated_at = now()
       RETURNING c.id, (xmax = 0) AS inserted`,
      [email.toLowerCase(), name, first, last, phone, notes, source ?? ""]
    );

    const contact = result.rows[0];
    const slugs = normaliseSlugs(parsed.data.tagSlugs);
    if (slugs.length) await applyTags(contact.id, slugs, req.user?.email ?? "admin");
    if (contact.inserted) {
      await recordActivity({ contactId: contact.id, kind: "created", title: "Added by hand" });
      await publishDomainEvent("contact_created", {
        eventKey: `contact-created:${contact.id}`,
        contactId: contact.id,
        email: email.toLowerCase(),
        name,
        source: source || "added by hand",
      });
    }

    await recordAdminAction({
      req,
      action: "contact.create",
      entityType: "contact",
      entityId: contact.id,
      after: { email, created: contact.inserted },
    });

    res.status(contact.inserted ? 201 : 200).json(rowToCamel(await loadContact(contact.id)));
  })
);

async function loadContact(id: number): Promise<Record<string, unknown>> {
  const result = await pool.query(
    `SELECT ${CONTACT_COLUMNS}, ${CONTACT_TAGS}, ${CONTACT_COMMUNITIES} FROM contacts c WHERE c.id = $1`,
    [id]
  );
  const row = result.rows[0];
  if (!row) throw notFound("Contact not found");
  return row;
}

/** Untruncated, server-side portability export for one CRM person. */
adminContactsRouter.get(
  "/:id/export",
  requireManage,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const contact = rowToCamel(await loadContact(id));
    const contactEmail = String((contact as Record<string, unknown>).email ?? "");
    const memberLink = await pool.query<{ id: number }>(
      `SELECT id FROM members WHERE contact_id = $1 ORDER BY id LIMIT 1`,
      [id],
    );
    const memberId = memberLink.rows[0]?.id ?? null;

    const [activity, orders, leads, forms, sequences, assessments, events, messages, subscriber, coaching] =
      await Promise.all([
        pool.query(`SELECT * FROM contact_activity WHERE contact_id = $1 ORDER BY occurred_at, id`, [id]),
        pool.query(`SELECT * FROM orders WHERE contact_id = $1 ORDER BY created_at, id`, [id]),
        pool.query(`SELECT * FROM leads WHERE contact_id = $1 ORDER BY created_at, id`, [id]),
        pool.query(`SELECT * FROM form_submissions WHERE contact_id = $1 ORDER BY created_at, id`, [id]),
        pool.query(`SELECT * FROM sequence_subscriptions WHERE contact_id = $1 ORDER BY entered_at, id`, [id]),
        pool.query(`SELECT * FROM assessment_attempts WHERE contact_id = $1 ORDER BY started_at, id`, [id]),
        pool.query(`SELECT * FROM event_registrations WHERE contact_id = $1 ORDER BY created_at, id`, [id]),
        pool.query(`SELECT * FROM email_messages WHERE contact_id = $1 ORDER BY created_at, id`, [id]),
        pool.query(`SELECT * FROM subscribers WHERE email::citext = $1::citext`, [contactEmail]),
        pool.query(`SELECT * FROM coaching_sessions WHERE contact_id = $1 ORDER BY created_at, id`, [id]),
      ]);

    let member: Record<string, unknown> | null = null;
    if (memberId !== null) {
      const [profile, sessions, enrollments, lessonProgress, courseProgress, memberships,
        posts, comments, reactions, grants, subscriptions, invoices, certificates] =
        await Promise.all([
          pool.query(
            `SELECT id, email::text AS email, name, first_name, last_name, avatar_url,
                    timezone, locale, status, email_verified_at, last_login_at, created_at, updated_at
               FROM members WHERE id = $1`,
            [memberId],
          ),
          pool.query(
            `SELECT id, user_agent, ip, created_at, last_used_at, expires_at, revoked_at
               FROM member_sessions WHERE member_id = $1 ORDER BY created_at, id`,
            [memberId],
          ),
          pool.query(`SELECT * FROM enrollments WHERE member_id = $1 ORDER BY created_at, id`, [memberId]),
          pool.query(`SELECT * FROM lesson_progress WHERE member_id = $1 ORDER BY first_viewed_at, id`, [memberId]),
          pool.query(`SELECT * FROM course_progress WHERE member_id = $1 ORDER BY started_at, id`, [memberId]),
          pool.query(`SELECT * FROM community_memberships WHERE member_id = $1 ORDER BY joined_at, id`, [memberId]),
          pool.query(`SELECT * FROM community_posts WHERE member_id = $1 ORDER BY created_at, id`, [memberId]),
          pool.query(`SELECT * FROM community_comments WHERE member_id = $1 ORDER BY created_at, id`, [memberId]),
          pool.query(`SELECT * FROM community_reactions WHERE member_id = $1 ORDER BY created_at, id`, [memberId]),
          pool.query(`SELECT * FROM access_grants WHERE member_id = $1 ORDER BY created_at, id`, [memberId]),
          pool.query(`SELECT * FROM subscriptions WHERE member_id = $1 ORDER BY created_at, id`, [memberId]),
          pool.query(
            `SELECT i.* FROM invoices i
              JOIN subscriptions s ON s.id = i.subscription_id
             WHERE s.member_id = $1 ORDER BY i.created_at, i.id`,
            [memberId],
          ),
          pool.query(`SELECT * FROM certificates WHERE member_id = $1 ORDER BY issued_at, id`, [memberId]),
        ]);
      member = {
        profile: rowToCamel(profile.rows[0] ?? {}),
        sessions: rowsToCamel(sessions.rows),
        enrollments: rowsToCamel(enrollments.rows),
        lessonProgress: rowsToCamel(lessonProgress.rows),
        courseProgress: rowsToCamel(courseProgress.rows),
        communityMemberships: rowsToCamel(memberships.rows),
        communityPosts: rowsToCamel(posts.rows),
        communityComments: rowsToCamel(comments.rows),
        communityReactions: rowsToCamel(reactions.rows),
        accessGrants: rowsToCamel(grants.rows),
        subscriptions: rowsToCamel(subscriptions.rows),
        invoices: rowsToCamel(invoices.rows),
        certificates: rowsToCamel(certificates.rows),
      };
    }

    await recordAdminAction({
      req,
      action: "contact.export",
      entityType: "contact",
      entityId: id,
    });

    res.json({
      exportedAt: new Date().toISOString(),
      contact,
      activity: rowsToCamel(activity.rows),
      orders: rowsToCamel(orders.rows),
      leads: rowsToCamel(leads.rows),
      formSubmissions: rowsToCamel(forms.rows),
      sequenceSubscriptions: rowsToCamel(sequences.rows),
      assessmentAttempts: rowsToCamel(assessments.rows),
      eventRegistrations: rowsToCamel(events.rows),
      emailMessages: rowsToCamel(messages.rows),
      subscriber: rowToCamel(subscriber.rows[0] ?? {}),
      coachingSessions: rowsToCamel(coaching.rows),
      member,
    });
  }),
);

/** Matches the cap the Lifecycle tab tells her about. */
const FEED_LIMIT = 500;

// A type alias, not an interface, so a row satisfies pg's QueryResultRow and
// rowToCamel's Record parameter without a cast.
type FeedRow = {
  id: string;
  kind: string;
  title: string;
  body: string;
  subject_type: string;
  subject_id: string;
  meta: Record<string, unknown> | null;
  occurred_at: Date;
};

/**
 * The Lifecycle feed: the timeline, plus the moments other tables already
 * record and the timeline never copied (QA sheet row 25).
 *
 * `contact_activity` is still the spine — it is what survives the deletion of
 * whatever an entry describes. Four kinds of moment Kajabi shows were never
 * written to it, so they are read from where they live, each given a string id
 * that cannot collide with an activity row's number:
 *
 *  - Email Delivery: marketing email this site sent them (broadcast, sequence,
 *    automation), from email_messages. Transactional mail is left out — a
 *    receipt isn't a marketing moment, and owner notifications about a person
 *    are addressed to the owner, not to them.
 *  - Automation Enrollment: automation_runs, test runs excepted.
 *  - Tag Added: contact_tags, except the tags the Kajabi import applied. Those
 *    carry the import's timestamp, not the day Kajabi tagged them (which the
 *    export doesn't hold), and 134 of them dated to one afternoon would bury
 *    the real timeline.
 *  - Offer Grant: access given by hand (access_grants not from a purchase),
 *    one entry per offer or product per minute, skipping any the bulk "Grant
 *    an offer" action already wrote to the timeline.
 *
 * Kajabi's own history — its broadcasts, deliveries and opt-ins — was not in
 * its contacts export, so for the people brought over the feed starts with
 * what the export did carry: the day Kajabi added them and their payments.
 */
async function lifecycleFeed(contactId: number): Promise<Record<string, unknown>[]> {
  const [activity, emails, automations, tagsAdded, grants] = await Promise.all([
    pool.query<FeedRow>(
      `SELECT id::text AS id, kind, title, body, subject_type, subject_id, meta, occurred_at
         FROM contact_activity
        WHERE contact_id = $1
        ORDER BY occurred_at DESC, id DESC
        LIMIT ${FEED_LIMIT}`,
      [contactId],
    ),
    pool.query<FeedRow>(
      `SELECT 'email-' || m.id AS id, 'email.delivered' AS kind,
              COALESCE(NULLIF(ec.name, ''), m.subject) AS title, '' AS body,
              m.source_type AS subject_type, COALESCE(m.source_id::text, '') AS subject_id,
              jsonb_build_object(
                'sourceType', m.source_type, 'subject', m.subject,
                'campaign', ec.name, 'sequence', es.name,
                'opened', m.first_opened_at IS NOT NULL, 'clicked', m.first_clicked_at IS NOT NULL
              ) AS meta,
              COALESCE(m.sent_at, m.created_at) AS occurred_at
         FROM email_messages m
         LEFT JOIN email_campaigns ec ON m.source_type = 'broadcast' AND ec.id = m.source_id
         LEFT JOIN email_sequences es ON m.source_type = 'sequence' AND es.id = m.source_id
        WHERE m.contact_id = $1
          AND m.source_type IN ('broadcast', 'sequence', 'automation')
          AND m.status IN ('sent', 'delivered')
        ORDER BY occurred_at DESC
        LIMIT ${FEED_LIMIT}`,
      [contactId],
    ),
    pool.query<FeedRow>(
      `SELECT 'automation-' || r.id AS id, 'automation.enrolled' AS kind, a.name AS title, '' AS body,
              'automation' AS subject_type, r.automation_id::text AS subject_id,
              jsonb_build_object('status', r.status) AS meta, r.created_at AS occurred_at
         FROM automation_runs r
         JOIN automations a ON a.id = r.automation_id
        WHERE r.contact_id = $1 AND NOT r.is_test
        ORDER BY r.created_at DESC
        LIMIT ${FEED_LIMIT}`,
      [contactId],
    ),
    pool.query<FeedRow>(
      `SELECT 'tag-' || ct.tag_id AS id, 'tag.added' AS kind, t.name AS title, '' AS body,
              'tag' AS subject_type, t.slug::text AS subject_id,
              jsonb_build_object('appliedBy', ct.applied_by) AS meta, ct.created_at AS occurred_at
         FROM contact_tags ct
         JOIN tags t ON t.id = ct.tag_id
        WHERE ct.contact_id = $1 AND ct.applied_by <> 'import'
        ORDER BY ct.created_at DESC
        LIMIT ${FEED_LIMIT}`,
      [contactId],
    ),
    pool.query<FeedRow>(
      `SELECT 'grant-' || MIN(ag.id) AS id, 'offer.granted' AS kind,
              COALESCE(MIN(o.title), MIN(p.title), '') AS title, '' AS body,
              CASE WHEN ag.offer_id IS NULL THEN 'product' ELSE 'offer' END AS subject_type,
              COALESCE(ag.offer_id, MIN(ag.product_id))::text AS subject_id,
              jsonb_build_object('source', MIN(ag.source)) AS meta,
              MIN(ag.granted_at) AS occurred_at
         FROM access_grants ag
         JOIN members m ON m.id = ag.member_id
         LEFT JOIN offers o ON o.id = ag.offer_id
         LEFT JOIN products p ON p.id = ag.product_id
        WHERE m.contact_id = $1
          AND ag.source <> 'purchase'
          AND NOT EXISTS (
            SELECT 1 FROM contact_activity a
             WHERE a.contact_id = $1 AND a.kind = 'offer_granted'
               AND a.subject_type = 'offer' AND a.subject_id = ag.offer_id::text)
        GROUP BY ag.offer_id, CASE WHEN ag.offer_id IS NULL THEN ag.product_id END,
                 date_trunc('minute', ag.granted_at)
        ORDER BY occurred_at DESC
        LIMIT ${FEED_LIMIT}`,
      [contactId],
    ),
  ]);

  return [...activity.rows, ...emails.rows, ...automations.rows, ...tagsAdded.rows, ...grants.rows]
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
    .slice(0, FEED_LIMIT)
    .map((row) => ({
      ...rowToCamel<Record<string, unknown>>(row),
      // Kajabi's event type and the sentence Kajabi would print, worked out
      // once here so the tab and its "Filter by event type" menu agree.
      eventType: lifecycleEventType(row.kind),
      headline: lifecycleHeadline({ kind: row.kind, title: row.title, body: row.body, meta: row.meta }),
    }));
}

/**
 * GET /:id — the person, and everything they have ever done.
 *
 * The timeline is the point of the screen. It is read from `contact_activity`
 * alone rather than assembled by joining five tables at request time, which is
 * what lets an entry survive the deletion of whatever it described.
 */
adminContactsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const contact = await loadContact(id);

    const [activity, orders, links] = await Promise.all([
      lifecycleFeed(id),
      pool.query(
        `SELECT o.id, o.status, o.currency, o.created_at,
                GREATEST(o.total_cents, o.amount_cents) AS total_cents, o.refunded_cents,
                o.amount_cents, o.offer_id, o.source, o.notes, o.custom_field_data,
                COALESCE(o.excluded_from_reports, false) AS excluded_from_reports,
                COALESCE(NULLIF(off.title, ''), o.course_title, '') AS title
           FROM orders o
           LEFT JOIN offers off ON off.id = o.offer_id
          WHERE o.contact_id = $1
          ORDER BY o.created_at DESC
          LIMIT 100`,
        [id]
      ),
      pool.query<{ member_id: number | null; lead_count: number; subscribed: boolean }>(
        `SELECT (SELECT m.id FROM members m WHERE m.contact_id = $1 ORDER BY m.id LIMIT 1) AS member_id,
                (SELECT COUNT(*)::int FROM leads l WHERE l.contact_id = $1) AS lead_count,
                -- "Is this person on the email list?" is the same question the
                -- Subscribers screen, the analytics tile and the campaign
                -- estimator ask, so it gets the same answer. It used to test
                -- for a row in the legacy subscribers table, which is written
                -- only by the public newsletter box — so a contact who had
                -- consented at checkout showed as not subscribed.
                EXISTS (
                  SELECT 1 FROM contacts c WHERE c.id = $1 AND ${MAILABLE_CONTACT_SQL}
                ) AS subscribed`,
        [id]
      ),
    ]);

    res.json({
      ...rowToCamel(contact),
      activity,
      orders: rowsToCamel(orders.rows),
      ...rowToCamel(links.rows[0] ?? {}),
      /*
       * Both confirmation states, reconciled into one answer, so the card
       * cannot say "Happy to hear from you" about somebody who is blocked from
       * posting because they never confirmed their address.
       */
      confirmation: await confirmationForContact(id),
    });
  })
);

export const updateSchema = z.object({
  name: z.string().trim().max(200).optional(),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(60).optional(),
  timezone: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(4000).optional(),
  emailMarketingStatus: z.enum(EMAIL_STATUSES).optional(),
});

adminContactsRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());
    const { name, firstName, lastName, phone, timezone, notes, emailMarketingStatus } = parsed.data;

    const before = await loadContact(id);

    const result = await pool.query(
      `UPDATE contacts AS c
          SET name       = COALESCE($2::text, c.name),
              first_name = COALESCE($3::text, c.first_name),
              last_name  = COALESCE($4::text, c.last_name),
              phone      = COALESCE($5::text, c.phone),
              timezone   = COALESCE(NULLIF($6::text, ''), c.timezone),
              notes      = COALESCE($7::text, c.notes),
              email_marketing_status = COALESCE($8::text, c.email_marketing_status),
              -- Who opted them out. Insights' "Unsubscribed by you" and the
              -- optOut=manual filter read 'admin' here; left alone, somebody
              -- taken off the list from their card was counted as having opted
              -- out themselves. Only an opt-out is stamped: writing 'admin' on a
              -- re-subscribe would count their own later unsubscribe as ours.
              consent_source = CASE
                WHEN $8::text = 'opted_out' AND c.email_marketing_status <> 'opted_out' THEN 'admin'
                ELSE c.consent_source END,
              -- Stamped whenever the answer changes, because "when did they opt
              -- out" is the question a complaint is answered with.
              opted_out_at = CASE
                WHEN $8::text IS NOT NULL AND $8::text NOT IN ('subscribed', 'unconfirmed')
                     AND c.email_marketing_status IN ('subscribed', 'unconfirmed') THEN now()
                ELSE c.opted_out_at END,
              opted_in_at = CASE
                WHEN $8::text = 'subscribed' AND c.email_marketing_status <> 'subscribed'
                  THEN now()
                ELSE c.opted_in_at END,
              updated_at = now()
        WHERE c.id = $1
        RETURNING c.id`,
      [id, name ?? null, firstName ?? null, lastName ?? null, phone ?? null, timezone ?? null, notes ?? null, emailMarketingStatus ?? null]
    );
    if (result.rowCount === 0) throw notFound("Contact not found");

    if (emailMarketingStatus && emailMarketingStatus !== before.email_marketing_status) {
      await recordActivity({
        contactId: id,
        kind: "email_preference",
        title:
          emailMarketingStatus === "subscribed"
            ? "Started receiving emails"
            : "Stopped receiving emails",
      });
    }

    await recordAdminAction({
      req,
      action: "contact.update",
      entityType: "contact",
      entityId: id,
      before: { emailMarketingStatus: before.email_marketing_status },
      after: { emailMarketingStatus: emailMarketingStatus ?? before.email_marketing_status },
    });

    const updated = rowToCamel(await loadContact(id));
    await dispatchEvent("contact.updated", {
      id: `contact-update:${id}:${Date.now()}`,
      contact: updated,
      changedBy: req.user?.email ?? "admin",
    });
    res.json(updated);
  })
);

/**
 * DELETE /:id
 *
 * The contact row goes; the silo rows behind it do not. `orders` and `members`
 * are the financial record behind money that actually moved, and their
 * `contact_id` is `ON DELETE SET NULL` precisely so an audience clean-up cannot
 * quietly take a year of payments with it.
 */
adminContactsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    await loadContact(id);
    // Webhook payloads are denormalised JSON and therefore cannot follow the
    // contact FK cascade. Remove those copies before erasing the person.
    await pool.query(
      `DELETE FROM webhook_deliveries
        WHERE payload->>'contactId' = $1
           OR payload->'contact'->>'id' = $1`,
      [String(id)],
    );
    const result = await pool.query(`DELETE FROM contacts WHERE id = $1`, [id]);
    if (result.rowCount === 0) throw notFound("Contact not found");

    await recordAdminAction({
      req,
      action: "contact.delete",
      entityType: "contact",
      entityId: id,
    });

    res.status(204).end();
  })
);

const tagsSchema = z.object({
  tagSlugs: z.array(z.string().max(80)).min(1).max(20),
});

adminContactsRouter.post(
  "/:id/tags",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = tagsSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Invalid payload", parsed.error.flatten());

    await loadContact(id);
    const slugs = normaliseSlugs(parsed.data.tagSlugs);
    if (slugs.length === 0) throw badRequest("Choose at least one tag");

    const added = await applyTags(id, slugs, req.user?.email ?? "admin");

    await recordAdminAction({
      req,
      action: "contact.tag",
      entityType: "contact",
      entityId: id,
      after: { tags: slugs, added },
    });

    res.json(rowToCamel(await loadContact(id)));
  })
);

adminContactsRouter.delete(
  "/:id/tags/:slug",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const removed = await removeTags(id, [req.params.slug]);
    if (removed === 0) throw notFound("Tag not found on this contact");

    await recordAdminAction({
      req,
      action: "contact.untag",
      entityType: "contact",
      entityId: id,
      before: { tag: req.params.slug },
    });

    res.json(rowToCamel(await loadContact(id)));
  })
);

const noteSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

/** A note the owner types after a call. It lands on the timeline with everything else. */
adminContactsRouter.post(
  "/:id/notes",
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Write something first", parsed.error.flatten());

    await loadContact(id);
    await recordActivity({
      contactId: id,
      kind: "note",
      title: "Note",
      body: parsed.data.body,
      meta: { author: req.user?.email ?? "" },
    });

    res.status(201).json({ ok: true });
  })
);

/* ------------------------------------------------------ manual purchases */

const manualPurchaseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  amountCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().trim().toLowerCase().length(3).default("usd"),
  paidAt: z.string().datetime({ offset: true }).optional(),
  note: z.string().trim().max(2000).default(""),
});

/**
 * Kajabi's "Create a manual purchase": money that changed hands somewhere the
 * checkout never saw — a bank transfer, cash at a retreat, a Venmo.
 *
 * It records the payment and nothing else. Access is granted separately from
 * the Products tab, the same as Kajabi keeps "Grant offer" its own action, so
 * logging a payment can never quietly hand out a course.
 */
adminContactsRouter.post(
  "/:id/purchases",
  requireManage,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const parsed = manualPurchaseSchema.safeParse(req.body);
    if (!parsed.success) throw badRequest("Say what they bought and what they paid", parsed.error.flatten());
    const contact = rowToCamel<{ email: string }>(await loadContact(id));
    const { title, amountCents, currency, paidAt, note } = parsed.data;

    const inserted = await pool.query<{ id: number; created_at: Date }>(
      `INSERT INTO orders
         (email, contact_id, course_title, amount_cents, subtotal_cents, total_cents,
          currency, status, source, notes, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $4, $4, $5, 'paid', 'manual', $6, COALESCE($7::timestamptz, now()), now())
       RETURNING id, created_at`,
      [contact.email, id, title, amountCents, currency, note, paidAt ?? null],
    );
    const order = inserted.rows[0];

    // The totals are denormalised and the rollup is hourly; bring this one
    // person up to date now so the page she's looking at is right.
    await pool.query(
      `UPDATE contacts c
          SET lifetime_value_cents = t.value_cents,
              order_count          = t.order_count,
              last_ordered_at      = t.last_ordered_at,
              updated_at           = now()
         FROM (
           SELECT COALESCE(SUM(GREATEST(total_cents, amount_cents) - refunded_cents)
                             FILTER (WHERE status IN ('paid', 'refunded')), 0)::int AS value_cents,
                  COUNT(*) FILTER (WHERE status IN ('paid', 'refunded'))::int       AS order_count,
                  MAX(created_at) FILTER (WHERE status IN ('paid', 'refunded'))     AS last_ordered_at
             FROM orders
            WHERE contact_id = $1
              AND ${REPORTABLE_ORDER("orders")}
         ) t
        WHERE c.id = $1`,
      [id],
    );

    await recordActivity({
      contactId: id,
      kind: "purchase",
      title: `Bought ${title}`,
      body: `Recorded by hand${note ? `: ${note}` : ""}`,
      subjectType: "order",
      subjectId: order.id,
      meta: { author: req.user?.email ?? "", manual: true },
      occurredAt: order.created_at,
    });
    await recordAdminAction({
      req,
      action: "contact.manual_purchase",
      entityType: "contact",
      entityId: String(id),
      after: { orderId: order.id, title, amountCents, currency },
    });

    res.status(201).json({ id: order.id });
  })
);

/* ---------------------------------------------------- email confirmation */

/**
 * The two admin overrides for email confirmation.
 *
 * These exist because confirmation gates the whole social product — posting,
 * commenting, and every point a member can earn all run through
 * `requireVerifiedEmail` — and the only way through it was a link in an email.
 * When mail does not arrive (an unverified sending domain, a provider account
 * under review, a corporate filter), every member is locked out permanently and
 * there is nothing anybody can do about it from inside the app.
 *
 * Both write an audit row and a timeline entry. Confirming somebody's address on
 * their behalf is a decision with a consequence — it lets that account post
 * under a name whose owner has not proved they hold the inbox — so it has to be
 * attributable afterwards to the administrator who made it.
 */
adminContactsRouter.post(
  "/:id/confirm-email",
  requireManage,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const contact = rowToCamel<{ email: string }>(await loadContact(id));
    const state = await confirmationForContact(id);

    if (state.memberId === null && state.contactStatus !== "unconfirmed") {
      throw badRequest(
        "There's nothing to confirm: this person has no account, and their mailing list " +
          "consent isn't waiting on a confirmation."
      );
    }

    const result =
      state.memberId === null
        ? await confirmContactListAsAdmin(id)
        : await confirmMemberEmailAsAdmin(state.memberId);

    // Kajabi's "Opt-in status" (QA rows 26/27) is the mailing list's double
    // opt-in and nothing else. When this took their list opt-in out of
    // waiting, that opt-in is now confirmed — on the administrator's word, and
    // audited below. Confirming only an account's address leaves it alone.
    if (result.before.contactStatus === "unconfirmed" && result.after.contactStatus === "subscribed") {
      await pool.query(
        `UPDATE contacts SET opt_in_confirmed_at = COALESCE(opt_in_confirmed_at, now()), updated_at = now()
          WHERE id = $1`,
        [id],
      );
    }

    if (result.changed) {
      await recordActivity({
        contactId: id,
        kind: "email.confirmed",
        title: "Email confirmed by hand",
        body: `${req.user?.email ?? "An administrator"} confirmed this address without the link being clicked.`,
        meta: { by: req.user?.email ?? "", memberId: state.memberId },
      });
    }

    await recordAdminAction({
      req,
      action: "contact.confirmEmail",
      entityType: "contact",
      entityId: id,
      before: {
        state: result.before.state,
        accountConfirmedAt: result.before.accountConfirmedAt,
        contactStatus: result.before.contactStatus,
      },
      after: {
        state: result.after.state,
        accountConfirmedAt: result.after.accountConfirmedAt,
        contactStatus: result.after.contactStatus,
        email: contact.email,
      },
    });

    res.json({ changed: result.changed, confirmation: result.after });
  })
);

/**
 * POST /:id/resend-confirmation
 *
 * Sends the confirmation email again and WAITS for the transport, so the answer
 * is what actually happened rather than "we tried". A refusal comes back with the
 * mail server's own words, which is the whole reason for pressing the button.
 */
adminContactsRouter.post(
  "/:id/resend-confirmation",
  requireManage,
  asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    await loadContact(id);
    const state = await confirmationForContact(id);

    if (state.memberId === null) {
      throw badRequest(
        "This person doesn't have an account, so there's no confirmation email to send them."
      );
    }
    if (state.accountConfirmedAt !== null) {
      throw badRequest("They've already confirmed this address — nothing needs sending.");
    }

    const member = await pool.query<{ id: number; email: string; first_name: string }>(
      `SELECT id, email::text AS email, first_name FROM members WHERE id = $1`,
      [state.memberId]
    );
    const row = member.rows[0];
    if (!row) throw notFound("Contact not found");

    const result = await sendMemberVerificationEmail(row, { awaitDelivery: true });

    await recordAdminAction({
      req,
      action: "contact.resendConfirmation",
      entityType: "contact",
      entityId: id,
      after: { memberId: row.id, to: row.email, state: result.state },
    });

    res.json({
      state: result.state,
      to: row.email,
      error: result.state === "failed" ? result.error : "",
      confirmation: state,
    });
  })
);
