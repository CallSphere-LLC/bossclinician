import type { OrgResolution, OrgSignals, OrgType } from './visitorTypes';

/**
 * Organisation classifier — pure, dependency-free, unit-testable.
 *
 * WHAT THIS IS (AND WHY IT IS HONEST TO BUILD IT OURSELVES)
 * --------------------------------------------------------
 * Every "reverse IP lookup" / "website visitor identification" vendor in the
 * RB2B / Leadfeeder / Clearbit-Reveal category is, at company level, doing the
 * same three joins we do here:
 *
 *   IP → ASN            (public BGP routing tables — anyone can mirror them)
 *   ASN → organisation  (RIR WHOIS: ARIN / RIPE / APNIC / LACNIC / AFRINIC)
 *   IP → PTR hostname   (reverse DNS the netblock owner publishes themselves)
 *
 * None of that is proprietary. It is the public plumbing of the internet, and a
 * vendor reselling it is charging for curation, not for access. So the raw
 * signal is free; this module is the curation half.
 *
 * WHERE WE ARE GENUINELY WEAKER THAN A PAID DATABASE — SAY IT OUT LOUD
 * -------------------------------------------------------------------
 * We only see the AUTONOMOUS SYSTEM, not the per-customer netblock assignment
 * inside it. A commercial database licenses (or scrapes, or crowd-sources) the
 * sub-allocations: it knows that 12.34.56.0/24 inside AT&T's AS7018 is leased to
 * "Acme Dental Group", where all we can see is "AT&T Services, Inc." — which we
 * will correctly refuse to report as a lead. Consequences to expect in the UI:
 *
 *   • Coverage is LOWER. Companies large enough to run their own AS, or to have
 *     a self-delegated PTR on their own domain, resolve well. A 12-person shop
 *     on a business cable line resolves to "consumer_isp" and stays anonymous.
 *   • Precision is HIGHER than naive reverse-IP, because we deliberately throw
 *     away everything that is not an organisation. The failure mode we refuse
 *     is the one that poisons this whole product category: reporting "Comcast"
 *     or "Cloudflare, Inc." as a hot account and letting sales chase a ghost.
 *
 * So: high precision, admitted-low recall, $0 data cost, and every verdict
 * carries `reasons[]` so a human can see exactly which string triggered it.
 *
 * PURITY CONTRACT
 * ---------------
 * No I/O, no DNS, no prisma, no npm deps, no clock, no randomness. Given the
 * same `OrgSignals` this returns the same `OrgResolution` forever, which is what
 * makes the enrichment cache in ipOrg.ts safe to keep indefinitely and
 * what makes the dictionaries below reviewable in a diff.
 *
 * MATCHING DISCIPLINE (the one rule that keeps false positives down)
 * -----------------------------------------------------------------
 * Rules come in two tiers:
 *   • Tier 1 — a named brand ("comcast", "digitalocean", "nordvpn"). Specific
 *     enough that we test it against the AS org string AND the PTR hostname.
 *   • Tier 2 — a generic keyword ("hosting", "wireless", "cloud"). Tested
 *     against the AS org string ONLY, never the PTR, because a perfectly normal
 *     corporate PTR is full of words like `server1`, `cloud`, `mail`, `vpn` and
 *     matching those would demote real companies into "hosting" en masse.
 * First match wins, and the array order below IS the precedence order.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Rule table
// ─────────────────────────────────────────────────────────────────────────────

type RuleTier = 1 | 2;

type ClassifyRule = {
  re: RegExp;
  type: OrgType;
  /** Human-readable evidence string, surfaced in `reasons[]`. */
  why: string;
  tier: RuleTier;
  /**
   * Tier-1 escape hatch: match the AS org string only, never the PTR.
   *
   * A handful of brands ARE ordinary hostname vocabulary — Malaysia's "unifi",
   * Poland's "Play", "Oracle", "Sprint". As an AS org string each is a decisive
   * brand match; as a DNS label each is something a normal company puts in front
   * of its own domain (`unifi.acme.com` is the default hostname of every Ubiquiti
   * controller on earth, `oracle.acme.com` fronts an internal database, `sprint.`
   * fronts a team dashboard). Testing those against the PTR silently demotes real
   * corporate netblocks to `consumer_isp`/`hosting`, which is the exact failure
   * this module exists to avoid — so they carry tier-1 confidence but tier-2
   * matching discipline.
   */
  orgOnly?: boolean;
};

/**
 * Apple iCloud Private Relay.
 *
 * This one gets its own check ahead of everything else because it is the single
 * most dangerous false positive in the whole module. Private Relay's egress is
 * operated BY CLOUDFLARE AND AKAMAI ON APPLE'S BEHALF, so the AS org string on a
 * Private Relay exit reads "Cloudflare, Inc." or "Akamai Technologies" — i.e. a
 * real, famous, extremely convincing company name attached to what is actually
 * an anonymous consumer iPhone. Report that as a lead and the console starts
 * claiming Cloudflare reads our pricing page every single day.
 *
 * We catch the signatures that appear in the strings we actually receive. The
 * airtight version of this check is Apple's published egress IP feed
 * (mask.icloud.com geofeed) matched per-netblock — that is a network-layer
 * concern and lives in the resolver, not in this pure function; when the
 * resolver knows, it passes the hint through in the org string.
 */
const PRIVATE_RELAY_SIGNATURES: RegExp[] = [
  /\b(?:apple|icloud)[\s._-]*private[\s._-]*relay\b/i,
  /\bprivate[\s._-]*relay\b/i,
  /\bmask(?:ed)?[.-]?icloud\.com\b/i,
  /\bapple[\s._-]*relay\b/i,
  /\.applecdn\.net$/i,
];

/**
 * Apple-operated egress delegated to a CDN partner: the AS org string names Apple
 * *and* the CDN, which is never what a real Apple corporate netblock looks like.
 *
 * These two are tested against the AS ORG STRING ONLY, never against the org and
 * the PTR concatenated. Both halves of the pattern have to come from the same
 * registry string for the signature to mean anything: a genuine Apple corporate
 * netblock whose PTR happens to sit in a CDN zone ("Apple Inc." +
 * `cf-1-2-3-4.cloudflare.com`) would otherwise match across the join and be
 * written off as an anonymous iPhone — precisely inverting the check's purpose.
 */
const PRIVATE_RELAY_ORG_ONLY_SIGNATURES: RegExp[] = [
  /\bapple\b[^\n]{0,40}\b(?:cloudflare|akamai)\b/i,
  /\b(?:cloudflare|akamai)\b[^\n]{0,40}\bapple\b/i,
];

/**
 * National research & education networks. These ASes carry hundreds of separate
 * institutions, so the AS org name is the BACKBONE, never the visitor's actual
 * university — which is why the institutional-PTR branch below prefers the
 * delegated DNS zone over this name when the two disagree.
 */
const NREN_UPSTREAM =
  /\binternet2\b|\bjisc\b|\bjanet\b|\bgeant\b|\brenater\b|\bdfn\b|\bsurfnet\b|\bcanarie\b|\baarnet\b|\bernet\b|\bcernet\b|\bnordunet\b|\bfunet\b|\bsunet\b|\bgarr\b|\brediris\b|\bkreonet\b|\bsinet\b/i;

const RULES: ClassifyRule[] = [
  // ── Tier 1: VPN / proxy / anonymiser brands ────────────────────────────────
  // Ahead of hosting on purpose: almost every VPN exit is *also* a datacenter,
  // and "this visitor is deliberately anonymised" is the more useful verdict.
  { tier: 1, type: 'vpn_proxy', why: 'NordVPN exit node', re: /\bnord\s?vpn\b|\btefincom\b|\bnordsecurity\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'ExpressVPN exit node', re: /\bexpress\s?vpn\b|\bexpress\s?vpn\s?int\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Surfshark exit node', re: /\bsurfshark\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Mullvad exit node', re: /\bmullvad\b|\bamagicom\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Private Internet Access exit node', re: /\bprivate\s?internet\s?access\b|\bprivateinternetaccess\b|\blondon\s?trust\s?media\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Proton VPN exit node', re: /\bproton\s?(?:vpn|ag|technologies|mail)\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'CyberGhost exit node', re: /\bcyber\s?ghost\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'IPVanish exit node', re: /\bip\s?vanish\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Windscribe exit node', re: /\bwindscribe\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'TunnelBear exit node', re: /\btunnel\s?bear\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'PureVPN exit node', re: /\bpure\s?vpn\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'VyprVPN exit node', re: /\bvypr\s?vpn\b|\bgolden\s?frog\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'TorGuard exit node', re: /\btor\s?guard\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Hotspot Shield exit node', re: /\bhotspot\s?shield\b|\banchor\s?free\b|\bpango\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Hide.me / ZenMate / Perfect Privacy exit node', re: /\bhide\.?me\b|\bzen\s?mate\b|\bperfect\s?privacy\b|\bmysterium\b|\bpsiphon\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Tor exit relay', re: /\btor[\s-]?exit\b|\btorservers\b|\bemerald\s?onion\b|\bapplied\s?privacy\b|\bnos[\s-]?oignons\b|\bquintex\s?alliance\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Residential-proxy / scraping network', re: /\bbright\s?data\b|\bluminati\b|\boxylabs\b|\bsmart\s?proxy\b|\bsmartproxy\b|\biproyal\b|\bsoax\b|\bproxy\s?rack\b|\bproxyline\b|\bnetnut\b|\bpacket\s?hub\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'VPN-heavy transit network', re: /\bm247\b|\bdatacamp\s?limited\b|\bcdn77\b/i },
  { tier: 1, type: 'vpn_proxy', why: 'Corporate security proxy (Zscaler/Netskope/iBoss)', re: /\bzscaler\b|\bnetskope\b|\biboss\b|\bforcepoint\b|\bmenlo\s?security\b/i },

  // ── Tier 1: hosting / cloud / CDN brands ───────────────────────────────────
  // Wins over the "business" residual: these ARE companies, but a visit from
  // one of their netblocks is a bot, a scraper or somebody's VM — never a lead.
  { tier: 1, type: 'hosting', why: 'Amazon AWS / EC2', re: /\bamazon\b|\baws\b|\bamazonaws\b|\bec2\b/i },
  { tier: 1, type: 'hosting', why: 'Google Cloud', re: /\bgoogle\b|\bgcp\b|\bgoogleusercontent\b|\b1e100\.net\b/i },
  { tier: 1, type: 'hosting', why: 'Microsoft Azure', re: /\bmicrosoft\b|\bazure\b|\bcloudapp\b|\bmsn[\s-]?as\b/i },
  { tier: 1, type: 'hosting', why: 'DigitalOcean', re: /\bdigital\s?ocean\b/i },
  { tier: 1, type: 'hosting', why: 'Linode / Akamai', re: /\blinode\b|\bakamai\b/i },
  { tier: 1, type: 'hosting', why: 'Vultr / Constant', re: /\bvultr\b|\bchoopa\b|\bconstant\s?company\b/i },
  { tier: 1, type: 'hosting', why: 'Hetzner', re: /\bhetzner\b|\byour-server\.de\b/i },
  { tier: 1, type: 'hosting', why: 'OVH', re: /\bovh\b|\bkimsufi\b|\bsoyoustart\b/i },
  { tier: 1, type: 'hosting', why: 'Scaleway / Online SAS', re: /\bscaleway\b|\bonline\s?s\.?a\.?s\b|\bdedibox\b/i },
  { tier: 1, type: 'hosting', why: 'Contabo', re: /\bcontabo\b/i },
  { tier: 1, orgOnly: true, type: 'hosting', why: 'Oracle Cloud', re: /\boracle\b/i },
  { tier: 1, type: 'hosting', why: 'Oracle Cloud (OCI DNS zone)', re: /\boraclecloud\b|\boraclevcn\b/i },
  { tier: 1, type: 'hosting', why: 'IBM Cloud / SoftLayer', re: /\bsoftlayer\b|\bibm\s?cloud\b|\bibm\s?corporation\b/i },
  { tier: 1, type: 'hosting', why: 'Alibaba Cloud', re: /\balibaba\b|\baliyun\b|\bali\s?cloud\b/i },
  { tier: 1, type: 'hosting', why: 'Tencent Cloud', re: /\btencent\b|\bqcloud\b/i },
  { tier: 1, type: 'hosting', why: 'Huawei Cloud', re: /\bhuawei\s?cloud\b/i },
  { tier: 1, type: 'hosting', why: 'Cloudflare', re: /\bcloudflare\b/i },
  { tier: 1, type: 'hosting', why: 'Fastly', re: /\bfastly\b/i },
  { tier: 1, type: 'hosting', why: 'Leaseweb / WorldStream / i3D', re: /\bleaseweb\b|\bworldstream\b|\bi3d\b|\bserverius\b/i },
  { tier: 1, type: 'hosting', why: 'Rackspace / Equinix', re: /\brackspace\b|\bequinix\b|\bdigital\s?realty\b|\bcyxtera\b/i },
  { tier: 1, type: 'hosting', why: 'Shared web host (GoDaddy/Bluehost/HostGator/Namecheap/DreamHost)', re: /\bgodaddy\b|\bblue\s?host\b|\bhost\s?gator\b|\bname\s?cheap\b|\bdream\s?host\b|\bsite\s?ground\b|\bwp\s?engine\b|\bautomattic\b/i },
  { tier: 1, type: 'hosting', why: 'European host (IONOS/Strato/Aruba/UpCloud/netcup)', re: /\bionos\b|\b1&1\b|\bstrato\b|\baruba\s?s\.?p\.?a\b|\bup\s?cloud\b|\bnetcup\b|\bkamatera\b|\bhostinger\b/i },
  { tier: 1, type: 'hosting', why: 'Budget VPS host', re: /\bquadranet\b|\bcolo\s?crossing\b|\bhost\s?winds\b|\binterserver\b|\bliquid\s?web\b|\bpsychz\b|\bservers\.com\b|\bbuyvm\b|\bfranTech\b/i },
  { tier: 1, type: 'hosting', why: 'PaaS / edge platform (Vercel/Netlify/Heroku/Fly/Render)', re: /\bvercel\b|\bnetlify\b|\bheroku\b|\bfly\.io\b|\brender\.com\b|\brailway\b|\bsupabase\b|\bsalesforce\b/i },

  // ── Tier 1: transit / backbone carriers ────────────────────────────────────
  // Added after live traffic exposed the exact false positive this classifier
  // exists to prevent: GTT Communications, Hurricane Electric, HostRoyale and
  // Oculus Networks were all resolving to `business` — a corporate-sounding AS
  // name with none of the generic hosting keywords in it — and surfacing in the
  // console as though a company were researching us. They are wholesale transit
  // and VPS operators; nobody at "Hurricane Electric" is reading our pricing.
  { tier: 1, type: 'hosting', why: 'Tier-1 / wholesale transit backbone', re: /\bhurricane\s?electric\b|\bhe\.net\b|\bgtt\s?communications\b|\bgtt\.net\b|\bcogent\b|\bzayo\b|\blumen\s?technologies\b|\blevel\s?3\b|\btelia\s?carrier\b|\barelion\b|\bntt\s?(?:america|communications|global)\b|\bpccw\s?global\b|\btata\s?communications\b|\bseabone\b|\bretn\b|\bcore-?backbone\b/i },
  { tier: 1, type: 'hosting', why: 'Wholesale VPS / bulletproof host', re: /\bhost\s?royale\b|\boculus\s?networks\b|\bm247\b|\bdatacamp\s?limited\b|\bcdn77\b|\bg-?core\b|\bstark\s?industries\b|\bexpereo\b|\bipxo\b|\brelia\s?bleSite\b|\bhostpapa\b|\bnforce\b|\bworldstream\b|\bhostkey\b|\bmelbicom\b|\bincognet\b|\bvirtual\s?systems\b/i },

  // ── Tier 1: mobile carriers ────────────────────────────────────────────────
  // Ahead of consumer ISP because several carriers share a brand with their
  // fixed-line arm; the more specific wireless string should win.
  { tier: 1, type: 'mobile_carrier', why: 'T-Mobile', re: /\bt-?mobile\b|\btmodns\b|\bmetro\s?pcs\b|\bmetropcs\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Verizon Wireless', re: /\bverizon\s?wireless\b|\bcellco\s?partnership\b|\bmyvzw\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'AT&T Mobility', re: /\bat&?t\s?mobility\b|\bnew\s?cingular\b|\bcingular\b|\bmobile\.att\.net\b/i },
  { tier: 1, orgOnly: true, type: 'mobile_carrier', why: 'Sprint', re: /\bsprint\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Sprint (PCS DNS zone)', re: /\bspcsdns\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'US Cellular / Boost / Cricket / TracFone', re: /\bu\.?s\.?\s?cellular\b|\bboost\s?mobile\b|\bcricket\s?wireless\b|\btracfone\b|\bmint\s?mobile\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Reliance Jio', re: /\bjio\b|\breliance\s?jio\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Bharti Airtel', re: /\bairtel\b|\bbharti\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Vodafone mobile', re: /\bvodafone\s?(?:idea|mobile|gmbh|limited|ltd|group|us|au|nz|it|es|pt|gr|ro|hu|cz)\b|\bvodafone-?ip\b|\bvi\s?india\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Orange mobile', re: /\borange\s?(?:mobile|espagne|polska|romania|moldova|belgium|slovensko)\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'O2 mobile', re: /\bo2\s?(?:uk|mobile|czech|deutschland)\b|\btelefonica\s?o2\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'Japanese carrier (docomo/au/SoftBank)', re: /\bdocomo\b|\bspmode\b|\bau-?net\b|\bkddi\b|\bsoftbank\s?(?:mobile|corp)\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'APAC carrier (Telstra/Optus/Singtel mobile)', re: /\btelstra\s?mobile\b|\boptus\s?mobile\b|\bsingtel\s?mobile\b|\bstarhub\s?mobile\b/i },
  { tier: 1, type: 'mobile_carrier', why: 'EMEA/LATAM carrier (MTN/Safaricom/STC/Zain/Ooredoo/Etisalat)', re: /\bmtn\b|\bsafaricom\b|\bstc\b|\bzain\b|\booredoo\b|\betisalat\b|\bturkcell\b|\bnos\s?comunica\b/i },

  // ── Tier 1: consumer / residential ISPs ────────────────────────────────────
  // US
  { tier: 1, type: 'consumer_isp', why: 'Comcast / Xfinity residential broadband', re: /\bcomcast\b|\bxfinity\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Charter / Spectrum residential broadband', re: /\bcharter\s?communications\b|\bspectrum\b|\btime\s?warner\s?cable\b|\btwc\b|\brr\.com\b|\bbright\s?house\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Cox residential broadband', re: /\bcox\s?communications\b|\bcox\.net\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Altice / Optimum / Suddenlink', re: /\baltice\b|\boptimum\b|\boptonline\b|\bsuddenlink\b|\bcablevision\b/i },
  { tier: 1, type: 'consumer_isp', why: 'CenturyLink / Lumen / Qwest', re: /\bcenturylink\b|\blumen\b|\bqwest\b|\blevel\s?3\b|\bembarq\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Frontier Communications', re: /\bfrontier\s?communications\b|\bfrontiernet\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Windstream', re: /\bwindstream\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Mediacom', re: /\bmediacom\b/i },
  { tier: 1, type: 'consumer_isp', why: 'WOW! / RCN / Astound', re: /\bwide\s?open\s?west\b|\bwowway\b|\bwow!\b|\brcn\b|\bastound\b|\bgrande\s?communications\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Cable One / Sparklight', re: /\bcable\s?one\b|\bsparklight\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Ziply / TDS / Consolidated', re: /\bziply\b|\btds\s?telecom\b|\bconsolidated\s?communications\b|\bfairpoint\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Satellite broadband (Hughes/Viasat/Starlink)', re: /\bhughes\b|\bviasat\b|\bexede\b|\bstarlink\b|\bspace\s?x\b|\bspacex\b/i },
  { tier: 1, type: 'consumer_isp', why: 'AT&T fixed-line broadband', re: /\bat&?t\b|\bsbcglobal\b|\bameritech\b|\bpacbell\b|\bbellsouth\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Verizon Fios / fixed-line broadband', re: /\bverizon\b|\bfios\b|\bmci\s?communications\b/i },
  // Canada
  { tier: 1, type: 'consumer_isp', why: 'Canadian residential broadband', re: /\brogers\s?communications\b|\brogers\s?cable\b|\bbell\s?canada\b|\bbell\s?aliant\b|\bbellnexxia\b|\btelus\b|\bshaw\s?communications\b|\bshawcable\b|\bvideotron\b|\bcogeco\b|\beastlink\b|\bsasktel\b|\bteksavvy\b/i },
  // UK / Ireland
  { tier: 1, type: 'consumer_isp', why: 'UK/IE residential broadband', re: /\bbritish\s?telecom\b|\bbt\s?(?:group|plc|broadband|central)\b|\bbtcentralplus\b|\bplusnet\b|\bsky\s?(?:uk|broadband|internet)\b|\bvirgin\s?media\b|\bvirginm\.net\b|\btalktalk\b|\bee\s?limited\b|\bzen\s?internet\b|\bhyperoptic\b|\bcommunity\s?fibre\b|\beir\b|\bvirgin\s?media\s?ireland\b/i },
  // DACH / Nordics / Benelux
  { tier: 1, type: 'consumer_isp', why: 'DACH residential broadband', re: /\bdeutsche\s?telekom\b|\bt-?online\b|\bt-?ipconnect\b|\bdtag\b|\bvodafone\s?kabel\b|\bkabel\s?deutschland\b|\bunitymedia\b|\bnetcologne\b|\bm-?net\b|\bswisscom\b|\bsunrise\b|\ba1\s?telekom\b|\bmagenta\b|\bdrei\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Nordic residential broadband', re: /\btelia\b|\btelenor\b|\btele2\b|\bcom\s?hem\b|\bbahnhof\b|\bbredband\b|\bglobalconnect\b|\belisa\b|\bdna\s?oyj\b|\bsonera\b|\bfibia\b|\byousee\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Benelux residential broadband', re: /\bkpn\b|\bziggo\b|\bxs4all\b|\bt-?mobile\s?thuis\b|\bdelta\s?fiber\b|\bproximus\b|\bbelgacom\b|\btelenet\b|\bvoo\b|\bpost\s?luxembourg\b/i },
  // France / Iberia / Italy / CEE
  { tier: 1, type: 'consumer_isp', why: 'French residential broadband', re: /\bfree\s?sas\b|\bproxad\b|\biliad\b|\borange\s?s\.?a\b|\bfrance\s?telecom\b|\bwanadoo\b|\bbouygues\b|\bsfr\b|\bnumericable\b|\bcompletel\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Iberian residential broadband', re: /\btelefonica\b|\bmovistar\b|\bjazztel\b|\bvodafone\s?ono\b|\bmasmovil\b|\beuskaltel\b|\bnos\s?sgps\b|\bmeo\b|\bportugal\s?telecom\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Italian residential broadband', re: /\btelecom\s?italia\b|\btim\s?s\.?p\.?a\b|\bfastweb\b|\bwind\s?tre\b|\binfostrada\b|\bteletu\b|\btiscali\b|\biliad\s?italia\b/i },
  { tier: 1, type: 'consumer_isp', why: 'CEE / CIS residential broadband', re: /\bupc\b|\bvectra\b|\bnetia\b|\borange\s?polska\b|\btpnet\b|\bo2\s?czech\b|\bcetin\b|\brostelecom\b|\bmts\b|\bbeeline\b|\bertelecom\b|\bkyivstar\b|\bukrtelecom\b|\bturk\s?telekom\b|\bttnet\b|\bsuperonline\b/i },
  { tier: 1, orgOnly: true, type: 'consumer_isp', why: 'Play (P4) Poland residential broadband', re: /\bplay\b|\bp4\s?sp\b/i },
  // APAC
  { tier: 1, type: 'consumer_isp', why: 'Japanese residential broadband', re: /\bntt\b|\bocn\b|\bnuro\b|\bso-?net\b|\bsony\s?network\b|\bbiglobe\b|\bjcom\b|\bj:?com\b|\bbbtec\b|\bplala\b|\basahi-?net\b|\bdion\b|\bnifty\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Korean residential broadband', re: /\bkorea\s?telecom\b|\bkt\s?corp\b|\bsk\s?broadband\b|\blg\s?dacom\b|\blg\s?uplus\b|\bhanaro\b/i },
  // `aapt` added from live traffic: an Australian TPG-owned carrier whose AS name
  // ("AAPT Limited") carries no ISP keyword at all, so it was landing in
  // `business` and being reported as a visiting account.
  { tier: 1, type: 'consumer_isp', why: 'ANZ residential broadband', re: /\btelstra\b|\boptus\b|\btpg\b|\biinet\b|\baapt\b|\bsuperloop\b|\bmyrepublic\b|\baussie\s?broadband\b|\bvocus\b|\bexetel\b|\bdodo\b|\bspark\s?new\s?zealand\b|\bvodafone\s?nz\b|\b2degrees\b|\bchorus\b/i },
  { tier: 1, orgOnly: true, type: 'consumer_isp', why: 'TM unifi Malaysia residential broadband', re: /\bunifi\b/i },
  { tier: 1, type: 'consumer_isp', why: 'SE-Asian residential broadband', re: /\bsingtel\b|\bsingnet\b|\bstarhub\b|\bm1\s?limited\b|\btelekom\s?malaysia\b|\bmaxis\b|\btime\s?dotcom\b|\btelkom\s?indonesia\b|\bindihome\b|\bbiznet\b|\bfirst\s?media\b|\bpldt\b|\bglobe\s?telecom\b|\bconverge\b|\btrue\s?internet\b|\b3bb\b|\bais\s?fibre\b|\bviettel\b|\bvnpt\b|\bfpt\s?telecom\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Indian residential broadband', re: /\bbsnl\b|\bmtnl\b|\bact\s?fibernet\b|\bhathway\b|\bexcitel\b|\btikona\b|\byou\s?broadband\b|\bden\s?networks\b|\bsify\b/i },
  { tier: 1, type: 'consumer_isp', why: 'Chinese residential broadband', re: /\bchina\s?telecom\b|\bchina\s?unicom\b|\bchina\s?mobile\b|\bchinanet\b|\b163data\b|\bcernet\b|\bchunghwa\b|\bhinet\b|\bhkt\b|\bpccw\b/i },
  // LATAM
  { tier: 1, type: 'consumer_isp', why: 'LATAM residential broadband', re: /\bclaro\b|\btelmex\b|\binfinitum\b|\bvivo\b|\btelefonica\s?brasil\b|\btim\s?brasil\b|\boi\s?s\.?a\b|\bveloxzone\b|\bnet\s?servicos\b|\balgar\b|\bizzi\b|\btotalplay\b|\bmegacable\b|\bcablevision\s?argentina\b|\btelecom\s?argentina\b|\bfibertel\b|\bentel\b|\betb\b|\btigo\b/i },

  // ── Tier 1: education ──────────────────────────────────────────────────────
  { tier: 1, type: 'education', why: 'National research & education network', re: NREN_UPSTREAM },
  // ── Tier 1: government ─────────────────────────────────────────────────────
  { tier: 1, type: 'government', why: 'Named government network', re: /\bnasa\b|\bdisa\b|\bdod\s?network\b|\bus\s?army\b|\bus\s?navy\b|\bair\s?force\b|\bgsa\b|\beuropean\s?commission\b|\bnhs\b|\bcabinet\s?office\b/i },

  // ── Tier 2: generic keywords (AS org string ONLY — never the PTR) ──────────
  { tier: 2, type: 'vpn_proxy', why: 'AS org names itself a VPN/proxy/anonymiser', re: /\bvpn\b|\bproxy\b|\banonym\w*\b|\bprivacy\s?(?:network|service)\b|\btor\s?network\b/i },
  { tier: 2, type: 'education', why: 'AS org reads as an educational institution', re: /\buniversit\w*|\bcollege\b|\bschool\b|\bacadem\w*|\bpolytechnic\b|\binstitute\s?of\s?technology\b|\bhochschule\b|\buniversidad\w*|\buniversidade\b|\buniversité\b|\bk-?12\b|\bschool\s?district\b|\bcampus\b/i },
  { tier: 2, type: 'government', why: 'AS org reads as a government body', re: /\bgovernment\b|\bgovt\b|\bministry\b|\bmunicipal\w*|\bcounty\s?of\b|\bcity\s?of\b|\bdepartment\s?of\b|\bdept\.?\s?of\b|\bstate\s?of\b|\bfederal\b|\bpublic\s?sector\b|\bcouncil\b|\bprefecture\b|\bcommune\s?de\b/i },
  { tier: 2, type: 'mobile_carrier', why: 'AS org describes a cellular network', re: /\bwireless\b|\bmobile\b|\bcellular\b|\bcelular\b|\blte\b|\bgprs\b|\bumts\b|\b[345]g\s?network\b|\bpcs\b|\bgsm\b/i },
  { tier: 2, type: 'hosting', why: 'AS org describes a hosting/datacenter network', re: /\bhosting\b|\bhoster\b|\bdata\s?cent(?:er|re)\b|\bdatacent(?:er|re)\b|\bcolo(?:cation)?\b|\bdedicated\s?server\b|\bservers?\b|\bvps\b|\bcloud\b|\bcdn\b|\bweb\s?host\w*|\bidc\b/i },
  { tier: 2, type: 'consumer_isp', why: 'AS org describes a consumer access network', re: /\bbroadband\b|\bcable\s?(?:tv|com|net)\w*|\bcablevision\b|\btelekom\w*|\btelecomunica\w*|\bfibra\b|\bfibernet\b|\bbanda\s?larga\b|\binternet\s?service\s?provider\b|\bresidential\b|\bdsl\b|\bfttx\b|\bftth\b/i },
];

// ─────────────────────────────────────────────────────────────────────────────
// PTR analysis
// ─────────────────────────────────────────────────────────────────────────────

/**
 * STRONG residential markers. Their presence in the first two labels of a PTR
 * means the hostname was minted by an access provider's auto-PTR generator, not
 * by a company's DNS admin. Seeing one is enough to demote to `consumer_isp`
 * even when the AS org string matched nothing in our dictionaries — which is how
 * we catch the long tail of ~40,000 small regional ISPs we will never enumerate.
 *
 * Membership here is a one-way demotion with no appeal, so a token only belongs
 * if a company's own DNS admin would never choose it. Three that used to live
 * here — `access`, `bb`, `cm` — failed that test and were moved to the weak set:
 * `access.acme.com` is the canonical name of every corporate VPN/SSL gateway
 * ever deployed, and two-letter tokens collide with initials. Nothing is lost by
 * the move, because the ISP hostnames that legitimately use them (`cm-1-2-3-4.`,
 * `bb-1-2-3-4.`) carry an embedded address, which is exactly what promotes a weak
 * marker to a residential verdict.
 */
const RESIDENTIAL_MARKERS = new Set([
  'dsl', 'adsl', 'vdsl', 'sdsl', 'xdsl', 'pppoe', 'ppp', 'pppox', 'dialup', 'dialin',
  'pool', 'pools', 'cust', 'custs', 'customer', 'customers', 'subscriber', 'subs',
  'broadband', 'bband', 'cable', 'cablemodem', 'cpe', 'modem',
  'dyn', 'dynamic', 'dynamicip', 'dynip', 'dhcp', 'hsd', 'hsd1', 'resnet',
  'residential', 'kabel', 'fibertel', 'catv', 'wimax', 'dial',
]);

/**
 * WEAK markers. On their own these are ambiguous — a company genuinely can name
 * a box `static` or `host` — so they only count when the hostname ALSO carries
 * an embedded IP address, which together is the classic ISP auto-PTR shape
 * (`static-1-2-3-4.example.net`). Checked in the leading label only.
 */
const WEAK_GENERIC_MARKERS = new Set([
  'static', 'ip', 'ipv4', 'ipv6', 'host', 'hosted', 'node', 'client', 'clients',
  'user', 'users', 'home', 'nat', 'cgn', 'cgnat', 'rev', 'reverse', 'generic',
  'unassigned', 'unallocated', 'unused', 'default', 'no-reverse', 'abuse', 'srv',
  'access', 'bb', 'cm',
]);

/** An IPv4 address baked into the hostname, dot- dash- or underscore-separated. */
const EMBEDDED_IPV4 = /(?:^|[.\-_])\d{1,3}[.\-_]\d{1,3}[.\-_]\d{1,3}[.\-_]\d{1,3}(?:[.\-_]|$)/;
/** IPv6 auto-PTRs and hex-blob labels, e.g. `2001-0db8-...` or `0a1b2c3d`. */
const HEX_BLOB_LABEL = /^[0-9a-f]{8,}$/;

type PtrAnalysis = {
  /** Normalised hostname (lowercased, trailing dot stripped) or null. */
  host: string | null;
  /** Registrable domain, or null when the PTR carries no company signal. */
  domain: string | null;
  /** Auto-generated ISP-style hostname — no company signal. */
  isGeneric: boolean;
  /** Specifically residential-shaped — strong enough to demote to consumer_isp. */
  isResidential: boolean;
  /** PTR sits under a known shared infrastructure/ISP domain. */
  isSharedInfra: boolean;
  /** .edu / .ac.<cc> — the institution delegated this zone itself. */
  isEducationTld: boolean;
  /** .gov / .mil (incl. .gov.<cc>). */
  isGovernmentTld: boolean;
};

/**
 * Second-level labels that are public suffixes under a 2-letter ccTLD. Covers
 * .co.uk / .com.au / .co.jp / .ac.uk / .com.br / .co.in and the rest of the long
 * tail generically, so we do not ship (or have to maintain) the full 15,000-line
 * Mozilla PSL for a job that only ever sees PTR hostnames.
 *
 * DELIBERATELY SHORT. This list is applied by inference — "any 2-letter TLD with
 * one of these in front of it is a public suffix" — so every entry that is ALSO
 * a plausible company label costs us a real domain. `web` used to be here, which
 * made `mail.web.de` register as its own domain and surfaced a company called
 * "Mail"; `me`, `tv`, `info`, `biz`, `id`, `in`, `ltd` and `plc` are the same
 * trap. The genuine registry suffixes that use those labels (`me.uk`, `web.id`,
 * `ltd.uk`, `in.ua`, `co.in`…) are enumerated explicitly in
 * MULTI_LABEL_SUFFIXES below, where they cannot over-reach.
 */
const CCTLD_SECOND_LEVELS = new Set([
  'com', 'net', 'org', 'edu', 'gov', 'mil', 'ac', 'co', 'ne', 'or', 'go',
  'gob', 'gouv', 'govt', 'sch', 'asn',
]);

/** Multi-label public suffixes that the ccTLD rule above cannot infer. */
const MULTI_LABEL_SUFFIXES = new Set([
  'com.ac', 'net.au', 'org.au', 'edu.au', 'gov.au', 'asn.au', 'id.au',
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk', 'sch.uk', 'nhs.uk',
  'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br',
  'co.jp', 'ne.jp', 'or.jp', 'ac.jp', 'go.jp', 'ad.jp', 'ed.jp', 'gr.jp', 'lg.jp',
  'co.kr', 'or.kr', 'ne.kr', 'go.kr', 'ac.kr', 're.kr', 'pe.kr',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'org.hk', 'net.hk', 'edu.hk', 'gov.hk',
  'com.tw', 'org.tw', 'net.tw', 'edu.tw', 'gov.tw',
  'com.sg', 'edu.sg', 'gov.sg', 'net.sg', 'org.sg',
  'com.my', 'net.my', 'org.my', 'edu.my', 'gov.my',
  'com.ph', 'net.ph', 'org.ph', 'edu.ph', 'gov.ph',
  'co.th', 'in.th', 'ac.th', 'go.th', 'or.th',
  'com.vn', 'net.vn', 'org.vn', 'edu.vn', 'gov.vn',
  'co.id', 'or.id', 'ac.id', 'go.id', 'web.id', 'my.id',
  'co.in', 'net.in', 'org.in', 'gen.in', 'firm.in', 'ind.in', 'ac.in', 'edu.in', 'res.in', 'gov.in',
  'com.mx', 'org.mx', 'net.mx', 'edu.mx', 'gob.mx',
  'com.ar', 'net.ar', 'org.ar', 'gob.ar', 'edu.ar',
  'com.co', 'net.co', 'org.co', 'edu.co', 'gov.co',
  'com.pe', 'com.ve', 'com.ec', 'com.uy', 'com.py', 'com.bo', 'com.do', 'com.gt',
  'co.za', 'org.za', 'net.za', 'ac.za', 'gov.za',
  'co.ke', 'co.tz', 'co.ug', 'com.ng', 'com.gh', 'com.eg', 'com.ma', 'com.tn',
  'co.il', 'org.il', 'net.il', 'ac.il', 'gov.il',
  'com.tr', 'net.tr', 'org.tr', 'edu.tr', 'gov.tr',
  'com.ua', 'net.ua', 'org.ua', 'in.ua', 'kiev.ua',
  'com.pl', 'net.pl', 'org.pl', 'edu.pl', 'gov.pl', 'waw.pl',
  'com.ru', 'net.ru', 'org.ru', 'spb.ru', 'msk.ru',
  'com.es', 'org.es', 'nom.es', 'edu.es', 'gob.es',
  'co.nz', 'net.nz', 'org.nz', 'govt.nz', 'ac.nz', 'school.nz',
  'co.at', 'or.at', 'ac.at', 'gv.at', 'priv.at',
  'com.au', 'com.pk', 'com.bd', 'com.lk', 'com.np', 'com.sa', 'com.qa', 'com.kw',
  'com.bh', 'com.om', 'com.jo', 'com.lb', 'com.cy', 'com.mt', 'com.gr',
  'co.hu', 'co.rs', 'co.me', 'com.hr', 'com.si', 'com.sk', 'com.cz', 'com.ro',
]);

/**
 * Domains whose PTRs are minted per-IP by an ISP, carrier or cloud provider.
 * Even when the leading label looks tame, the registrable domain tells us
 * nothing about WHO the visitor is — only who sold them connectivity. Returning
 * null for these is what stops `companyDomain` filling up with `comcast.net`.
 */
const SHARED_INFRA_DOMAINS = new Set([
  // cloud / CDN
  'amazonaws.com', 'awsglobalaccelerator.com', 'googleusercontent.com', '1e100.net',
  'cloudapp.net', 'cloudapp.azure.com', 'azure.com', 'microsoft.com', 'msn.com',
  'digitalocean.com', 'linode.com', 'linodeusercontent.com', 'vultr.com',
  'vultrusercontent.com', 'choopa.net', 'hetzner.de', 'hetzner.com', 'your-server.de',
  'ovh.net', 'ovh.ca', 'ovh.com', 'kimsufi.com', 'scaleway.com', 'online.net',
  'contabo.net', 'contabo.host', 'oraclecloud.com', 'oraclevcn.com', 'softlayer.com',
  'aliyun.com', 'aliyuncs.com', 'qcloud.com', 'myqcloud.com', 'huaweicloud.com',
  'cloudflare.com', 'fastly.net', 'akamaitechnologies.com', 'akamai.com',
  'leaseweb.com', 'leaseweb.net', 'worldstream.nl', 'secureserver.net',
  'hostgator.com', 'bluehost.com', 'namecheap.com', 'dreamhost.com', 'ionos.com',
  'strato.de', 'aruba.it', 'upcloud.host', 'netcup.net', 'hostinger.com',
  // US ISPs / carriers
  'comcast.net', 'xfinity.com', 'rr.com', 'charter.com', 'spectrum.com',
  'twcable.com', 'cox.net', 'optonline.net', 'suddenlink.net', 'altice.net',
  'centurylink.net', 'qwest.net', 'lumen.com', 'frontiernet.net', 'windstream.net',
  'mediacomcc.com', 'wowway.com', 'rcn.net', 'cableone.net', 'ziplyfiber.com',
  'tds.net', 'hughes.net', 'viasat.com', 'starlinkisp.net', 'sbcglobal.net',
  'att.net', 'prod.att.net', 'verizon.net', 'myvzw.com', 'tmodns.net', 'spcsdns.net',
  't-mobile.com', 'uscc.net',
  // Canada
  'telus.net', 'shawcable.net', 'rogers.com', 'bell.ca', 'sympatico.ca',
  'videotron.ca', 'cogeco.net', 'eastlink.ca', 'sasknet.sk.ca',
  // UK / EU
  'btcentralplus.com', 'plus.net', 'virginm.net', 'ntlworld.com', 'sky.com',
  'talktalk.net', 'ee.co.uk', 'zen.co.uk', 't-ipconnect.de', 'dtag.de',
  'telekom.de', 'unitymedia.de', 'kabel-badenwuerttemberg.de', 'vodafone-ip.de',
  'proxad.net', 'orange.fr', 'wanadoo.fr', 'sfr.net', 'bbox.fr', 'numericable.fr',
  'kpn.net', 'ziggo.nl', 'telenet.be', 'proximus.be', 'telia.com', 'telia.net',
  'telenor.net', 'tele2.se', 'comhem.se', 'swisscom.ch', 'a1.net',
  'rima-tde.net', 'telefonica.es', 'dynamic.jazztel.es', 'telecomitalia.it',
  'fastwebnet.it', 'windtre.it', 'tiscali.it',
  // APAC
  'ocn.ne.jp', 'dion.ne.jp', 'au-net.ne.jp', 'spmode.ne.jp', 'bbtec.net',
  'so-net.ne.jp', 'plala.or.jp', 'nuro.jp', 'jcom.co.jp', 'kt.com', 'kornet.net',
  'telstra.net', 'optusnet.com.au', 'tpgi.com.au', 'iinet.net.au',
  'singnet.com.sg', 'starhub.net.sg', 'streamyx.com', 'tm.net.my',
  'jio.com', 'airtelbroadband.in', 'bsnl.in', 'actcorp.in',
  '163data.com.cn', 'chinatelecom.cn', 'chinaunicom.cn', 'hinet.net', 'pccw.com',
  // LATAM
  'claro.com.br', 'telmex.net.mx', 'prod-infinitum.com.mx', 'vivo.com.br',
  'timbrasil.com.br', 'veloxzone.com.br', 'oi.net.br', 'fibertel.com.ar',
  'telecom.com.ar', 'izzi.net.mx', 'totalplay.net',
]);

/** Split a DNS label into word tokens (`c-73-100`, `dsl_pool` → tokens). */
function labelTokens(label: string): string[] {
  return label.split(/[-_]/).filter((t) => t.length > 0);
}

function hasMarker(label: string, markers: Set<string>): boolean {
  return labelTokens(label).some((t) => markers.has(t));
}

/**
 * Normalise a PTR hostname: lowercase, strip the root dot, any brackets/port and
 * any zone index, then reject everything that is not actually a hostname.
 *
 * The length cap is a denial-of-service control, not tidiness. `ptrHost` arrives
 * from a third-party DNS answer, and every regex in this module is then run over
 * it — a resolver that returned a megabyte-long "hostname" would turn one beacon
 * into ~1.2s of CPU (measured). A DNS name cannot exceed 253 characters, so
 * anything longer is malformed by definition and truncation loses nothing real.
 */
const MAX_HOST_LEN = 253;

function normalisePtrHost(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const host = String(raw)
    .slice(0, MAX_HOST_LEN * 2) // bound the work BEFORE any regex touches it
    .trim()
    .toLowerCase()
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/:\d+$/, '')
    .replace(/%.*$/, '') // IPv6 zone index
    .replace(/\.+$/, '');
  if (!host || host.length > MAX_HOST_LEN || !host.includes('.')) return null;
  // A bare IP literal is not a PTR.
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
  // `.in-addr.arpa` / `.ip6.arpa` names are the reverse-DNS QUESTION, never the
  // answer. A caller that passes one through has plumbed the query into the
  // signal slot; treating it as a hostname would mint a company called "4" out
  // of `4.3.2.1.in-addr.arpa`.
  if (/\.(?:in-addr|ip6)\.arpa$/.test(host)) return null;
  if (!/^[a-z0-9.\-_]+$/.test(host)) return null;
  return host;
}

/**
 * The registrable domain of a hostname, honouring multi-part public suffixes.
 * `mail.acme.co.uk` → `acme.co.uk`, `www.acme.com` → `acme.com`.
 */
function registrableDomain(host: string): string | null {
  const labels = host.split('.').filter((l) => l.length > 0);
  if (labels.length < 2) return null;
  const tld = labels[labels.length - 1] ?? '';
  const sld = labels[labels.length - 2] ?? '';
  const lastTwo = `${sld}.${tld}`;

  const suffixIsKnown = MULTI_LABEL_SUFFIXES.has(lastTwo);
  const suffixIsInferred = !suffixIsKnown && tld.length === 2 && CCTLD_SECOND_LEVELS.has(sld);
  const take = suffixIsKnown || suffixIsInferred ? 3 : 2;

  if (labels.length < take) {
    // The host IS the suffix. When the suffix is one we enumerated ("co.uk"),
    // that is a real dead end and there is no registrable domain to report.
    // When it was only INFERRED by the 2-letter-ccTLD rule, the inference is the
    // less likely explanation of a bare 2-label host, so fall back to treating
    // it as an ordinary domain rather than losing it entirely.
    return suffixIsInferred ? lastTwo : null;
  }
  return labels.slice(labels.length - take).join('.');
}

function analysePtr(raw: string | null | undefined): PtrAnalysis {
  const host = normalisePtrHost(raw);
  if (!host) {
    return {
      host: null,
      domain: null,
      isGeneric: false,
      isResidential: false,
      isSharedInfra: false,
      isEducationTld: false,
      isGovernmentTld: false,
    };
  }

  const labels = host.split('.');
  const lead = labels[0] ?? '';
  const second = labels[1] ?? '';
  const embeddedIp = EMBEDDED_IPV4.test(host);
  const hexBlob = HEX_BLOB_LABEL.test(lead);
  // ≥6 digits inside one label is the auto-PTR fingerprint even without separators.
  const digitHeavy = (lead.match(/\d/g) ?? []).length >= 6;

  const residentialMarker = hasMarker(lead, RESIDENTIAL_MARKERS) || hasMarker(second, RESIDENTIAL_MARKERS);
  const weakMarker = hasMarker(lead, WEAK_GENERIC_MARKERS);

  const isResidential = residentialMarker || (embeddedIp && weakMarker);
  // A weak marker on its own does NOT make the hostname generic — `srv.acme.com`
  // still names a company. It only counts alongside an embedded address, which
  // is the ISP auto-PTR shape handled above.
  const isGeneric = isResidential || embeddedIp || hexBlob || digitHeavy;

  const domainCandidate = registrableDomain(host);
  const isSharedInfra = domainCandidate != null && SHARED_INFRA_DOMAINS.has(domainCandidate);

  const isEducationTld = /\.edu$/.test(host) || /\.(?:edu|ac)\.[a-z]{2}$/.test(host);
  const isGovernmentTld = /\.(?:gov|mil)$/.test(host) || /\.(?:gov|mil|gob|govt|gouv)\.[a-z]{2}$/.test(host);

  return {
    host,
    // A PTR only yields a usable company domain when it is neither auto-generated
    // nor parked on somebody else's shared infrastructure zone.
    domain: isGeneric || isSharedInfra ? null : domainCandidate,
    isGeneric,
    isResidential,
    isSharedInfra,
    isEducationTld,
    isGovernmentTld,
  };
}

/**
 * The registrable domain behind a PTR hostname, or null when the hostname is an
 * auto-generated ISP/cloud pattern that carries no company signal.
 *
 * Exported because the resolver and the admin console both want the "is there a
 * real company domain here?" answer without re-running the full classifier.
 */
export function domainFromPtr(ptrHost: string | null | undefined): string | null {
  return analysePtr(ptrHost).domain;
}

// ─────────────────────────────────────────────────────────────────────────────
// Organisation name cleaning
// ─────────────────────────────────────────────────────────────────────────────

/** Registry placeholders that mean "we know nothing" — never a company name. */
const JUNK_ORG_NAMES = new Set([
  '', '-', '--', 'n/a', 'na', 'none', 'null', 'nil', 'unknown', 'unknown org',
  'not disclosed', 'undisclosed', 'private', 'private customer', 'privatecustomer',
  'reserved', 'unallocated', 'unassigned', 'no name', 'noname', 'customer',
  'private individual', 'redacted', 'redacted for privacy', 'data redacted',
  'ip address block', 'default', 'test', 'tbd', 'other',
]);

/**
 * Two-letter tokens that are legal-entity suffixes, NOT the ISO country code
 * that Team Cymru appends. Without this exclusion `cleanOrgName` would turn
 * "Klarna Bank, AB" into "Klarna Bank," and "Renault, SA" into "Renault,".
 */
const TWO_LETTER_LEGAL_SUFFIXES = new Set([
  'SA', 'AG', 'AB', 'AS', 'BV', 'NV', 'SL', 'KK', 'PC', 'PA', 'LP', 'GK', 'OY',
  'KG', 'SE', 'CV', 'DO', 'SP', 'ZO',
]);

/** Tokens that stay uppercase when we title-case an ALL-CAPS registry name. */
const KEEP_UPPERCASE = new Set([
  'LLC', 'INC', 'LTD', 'PLC', 'LLP', 'LP', 'SA', 'AG', 'AB', 'AS', 'BV', 'NV',
  'SL', 'SRL', 'SPA', 'GMBH', 'KG', 'OY', 'KK', 'PTY', 'PTE', 'CO', 'CORP',
  'USA', 'US', 'UK', 'EU', 'IT', 'AI', 'IP', 'ISP', 'BT', 'IBM', 'HP',
  'SAP', 'BMW', 'UPS', 'NHS', 'MIT', 'UCLA', 'NASA', 'CERN', 'DHL', 'KPN',
]);

/**
 * Connector words that stay lowercase mid-name, so "US DEPARTMENT OF ENERGY"
 * comes out as "US Department of Energy" and not "US Department OF Energy".
 */
const LOWERCASE_CONNECTORS = new Set([
  'of', 'and', 'the', 'for', 'de', 'del', 'della', 'du', 'da', 'das', 'dos',
  'la', 'le', 'les', 'van', 'von', 'der', 'den', 'y', 'e', 'a', 'in', 'on', 'at',
]);

function titleCaseOrgWord(word: string, index = 0): string {
  const bare = word.replace(/[^A-Za-z0-9&]/g, '');
  if (bare.length === 0) return word;
  const upper = bare.toUpperCase();
  if (KEEP_UPPERCASE.has(upper)) return word.toUpperCase();
  if (index > 0 && LOWERCASE_CONNECTORS.has(bare.toLowerCase())) return word.toLowerCase();
  // Short all-caps tokens are almost always acronyms (RBC, SNCF, NTT) — leave them.
  if (bare.length <= 3) return word.toUpperCase();
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Canonicalise the legal suffix so "ACME CORP, L.L.C." reads like a company. */
function normaliseLegalSuffix(name: string): string {
  return name
    .replace(/\bL\.\s?L\.\s?C\.?\b/gi, 'LLC')
    .replace(/\bllc\b/gi, 'LLC')
    .replace(/\bL\.\s?P\.?\b/g, 'LP')
    // NB: `\bInc\b\.?` (not `\bInc\.?\b`) — the latter cannot consume the trailing
    // dot when a non-word char follows, and silently produces "Inc..".
    .replace(/\bInc\b\.?/gi, 'Inc.')
    .replace(/\bIncorporated\b/gi, 'Inc.')
    .replace(/\bCorp\b\.?/gi, 'Corp.')
    .replace(/\bCorporation\b/gi, 'Corporation')
    .replace(/\bLtd\b\.?/gi, 'Ltd')
    .replace(/\bLimited\b/gi, 'Limited')
    .replace(/\bGmbH\b/gi, 'GmbH')
    .replace(/\bS\.\s?A\.\s?R\.\s?L\b\.?/gi, 'SARL')
    .replace(/\bS\.\s?P\.\s?A\b\.?/gi, 'S.p.A.')
    .replace(/\bB\.\s?V\b\.?/g, 'B.V.')
    .replace(/\bPty\b\.?/gi, 'Pty')
    .replace(/\bPte\b\.?/gi, 'Pte')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Turn a raw registry string into something a salesperson can read.
 *
 * The registries are not a product; they are a 1990s flat file. Team Cymru's
 * whois service hands back the AS handle glued to the org name and the country:
 *
 *   "GOOGLE - Google LLC, US"                   → "Google LLC"
 *   "COMCAST-7922 - Comcast Cable Comms, LLC"   → "Comcast Cable Comms, LLC"
 *   "AS15169 Google LLC"                        → "Google LLC"
 *   "PRIVATE CUSTOMER"                          → null
 *
 * Returns null for anything that is a placeholder rather than an organisation,
 * because a null name is what makes the console say "unidentified network"
 * instead of inventing a lead called "Reserved".
 */
export function cleanOrgName(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  // Bound the raw string BEFORE the regex chain below runs over it — see the
  // note on MAX_ORG_TEXT_LEN; this is third-party WHOIS text.
  let s = String(raw).slice(0, MAX_ORG_TEXT_LEN).replace(/\s+/g, ' ').trim();
  if (!s) return null;

  // "AS15169 Google LLC" / "AS15169, Google LLC" — leading AS number.
  s = s.replace(/^AS\s?\d+\s*[,:\-]?\s*/i, '');
  // "GOOGLE - Google LLC" — the all-caps registry HANDLE Cymru prefixes.
  // Requires an uppercase handle so real hyphenated names ("T-Mobile - ...")
  // and lowercase prose are left alone.
  s = s.replace(/^[A-Z0-9][A-Z0-9&._-]{1,31}\s+-\s+/, '');
  // Trailing "(AS15169)" / ", AS15169".
  s = s.replace(/\s*[,(]?\s*AS\d+\)?\s*$/i, '');
  // Trailing ISO country the registry appends: ", US" — unless those two letters
  // are actually a legal suffix.
  const countryTail = /,\s*([A-Za-z]{2})$/.exec(s);
  if (countryTail && !TWO_LETTER_LEGAL_SUFFIXES.has((countryTail[1] ?? '').toUpperCase())) {
    s = s.slice(0, countryTail.index);
  }
  s = s.replace(/^[\s,\-.]+/, '').replace(/[\s,\-.]+$/, '').trim();
  if (!s) return null;

  const probe = s.toLowerCase().replace(/[.,]/g, '').trim();
  if (JUNK_ORG_NAMES.has(probe)) return null;
  // Digits-only or punctuation-only.
  if (!/[A-Za-z]/.test(s)) return null;
  if (s.replace(/[^A-Za-z]/g, '').length < 2) return null;
  // A bare registry handle with no org name behind it — "AS-SET-1", "COMCAST-7922".
  // Hyphenated ALL-CAPS with a digit, or an AS- prefix, and never any whitespace.
  if (/^[A-Z0-9]+(?:[-_][A-Z0-9]+)+$/.test(s) && (/\d/.test(s) || /^AS[-_]/.test(s))) return null;

  // Registry names arrive SHOUTING more often than not; title-case them so the
  // console does not look like a ransom note. This runs BEFORE suffix
  // normalisation — otherwise the injected "Inc."/"Corp." lowercase letters make
  // the string look mixed-case and "ACME" never gets folded.
  if (!/[a-z]/.test(s)) {
    s = s.split(' ').map((w, i) => titleCaseOrgWord(w, i)).join(' ');
  }
  s = normaliseLegalSuffix(s).trim();
  return s.length >= 2 ? s : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Name ↔ domain agreement
// ─────────────────────────────────────────────────────────────────────────────

/** Words that carry no identity, dropped before comparing a name to a domain. */
const NAME_STOPWORDS = new Set([
  'the', 'and', 'of', 'for', 'llc', 'inc', 'ltd', 'limited', 'corp', 'corporation',
  'company', 'co', 'group', 'holdings', 'holding', 'plc', 'llp', 'lp', 'gmbh',
  'sarl', 'spa', 'bv', 'nv', 'ab', 'as', 'sa', 'ag', 'oy', 'pty', 'pte', 'kk',
  'international', 'global', 'services', 'service', 'solutions', 'systems',
  'technologies', 'technology', 'networks', 'network', 'communications', 'telecom',
]);

function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t.length > 0 && !NAME_STOPWORDS.has(t));
}

/**
 * Does the AS org name and the PTR domain describe the SAME entity?
 *
 * This is the single strongest piece of evidence available to us: the netblock
 * owner in WHOIS and the DNS zone the reverse record points into agree, which
 * means the company both owns the address space and administers its own DNS.
 * That combination is very hard to fake and effectively never happens by
 * accident on an ISP-assigned line.
 */
function orgAgreesWithDomain(orgName: string, domain: string): boolean {
  const label = (domain.split('.')[0] ?? '').replace(/[^a-z0-9]/g, '');
  if (label.length < 3) return false;
  const tokens = nameTokens(orgName);
  if (tokens.length === 0) return false;
  const joined = tokens.join('');
  if (tokens.includes(label)) return true;
  if (joined === label) return true;
  if (joined.length >= 4 && label.startsWith(joined)) return true;
  if (label.length >= 4 && joined.startsWith(label)) return true;
  if (tokens.some((t) => t.length >= 4 && label.includes(t))) return true;
  // Acronym form: "International Business Machines" ↔ ibm.com
  const acronym = tokens.map((t) => t.charAt(0)).join('');
  if (acronym.length >= 3 && acronym === label) return true;
  return false;
}

/**
 * Infrastructure labels that name a MACHINE, not an organisation. They can only
 * reach `nameFromDomain` when the registrable-domain derivation was wrong about
 * where the public suffix ends (`mail.web.de` → label "mail"), and the resulting
 * lead — a company called "Mail", "Host" or "Gateway" — is exactly the kind of
 * fabricated account this module exists to refuse.
 */
const NON_COMPANY_LABELS = new Set([
  'mail', 'smtp', 'imap', 'pop', 'pop3', 'webmail', 'mx', 'www', 'www1', 'www2',
  'ns', 'ns1', 'ns2', 'ns3', 'dns', 'host', 'hosts', 'server', 'srv', 'gw',
  'gateway', 'router', 'firewall', 'fw', 'vpn', 'proxy', 'relay', 'edge', 'node',
  'web', 'net', 'ip', 'ipv4', 'ipv6', 'static', 'dynamic', 'dyn', 'test', 'dev',
  'staging', 'localhost', 'local', 'home', 'default', 'unknown', 'no-reverse',
]);

/**
 * Best-effort company name when the registry gave us nothing but DNS did.
 *
 * Returns null rather than a string whenever the label cannot produce a name a
 * salesperson could act on — an empty result (a label of pure separators, e.g.
 * `---.ac.uk`) or a pure infrastructure word. The old signature could not say
 * "no" and returned `''`, which flowed straight into `companyName` and put a
 * blank-named account in the console.
 */
function nameFromDomain(domain: string): string | null {
  const label = (domain.split('.')[0] ?? domain).trim();
  if (!label || NON_COMPANY_LABELS.has(label)) return null;
  const name = label
    .split(/[-_]/)
    .filter((p) => p.length > 0)
    .map(titleCaseOrgWord)
    .join(' ')
    .trim();
  if (!name || !/[a-z0-9]/i.test(name)) return null;
  return name;
}

/**
 * Does this read like an actual corporate entity rather than a lone keyword?
 * "Acme Dental Group, LLC" yes; "Networks" no. Used to decide whether the AS
 * org string alone is worth ~65 confidence or only ~55.
 */
function looksCorporate(name: string): boolean {
  if (/\b(?:llc|inc|ltd|limited|corp|corporation|gmbh|s\.p\.a|sarl|b\.v|plc|llp|pty|pte|ag|holdings?|group|company)\b/i.test(name)) {
    return true;
  }
  return name.trim().split(/\s+/).length >= 2;
}

// ─────────────────────────────────────────────────────────────────────────────
// Misc normalisation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Longest AS org / ISP string we will look at. WHOIS org names are a few dozen
 * characters; the cap exists because this string is third-party input that ~65
 * regexes are then run over, and an unbounded one turns a fire-and-forget beacon
 * into seconds of blocking CPU. Slicing before the whitespace collapse keeps the
 * bound on the raw input, not on the already-processed one.
 */
const MAX_ORG_TEXT_LEN = 512;

function trimOrNull(v: string | null | undefined): string | null {
  if (v == null) return null;
  const s = String(v).slice(0, MAX_ORG_TEXT_LEN).replace(/\s+/g, ' ').trim();
  return s.length > 0 ? s : null;
}

/**
 * "AS15169" / "as15169" / "AS 15169" / "AS-15169" / 15169 → "15169".
 *
 * Normalisation has to be total, because this string is a JOIN KEY: the console
 * groups by it and the cache stores it, so "0015169" and "15169" must not be two
 * different Googles. Values outside the 32-bit AS number space are rejected —
 * they are parse debris, not autonomous systems. AS0 is reserved and never
 * announces anything, so it is treated as absent too.
 */
const MAX_ASN = 4294967295;

function normaliseAsn(v: string | null | undefined): string | null {
  const s = trimOrNull(v);
  if (!s) return null;
  const m = /^as[\s_-]?(\d{1,10})$|^(\d{1,10})$/i.exec(s);
  const digits = m?.[1] ?? m?.[2];
  if (!digits) return null;
  const n = Number(digits);
  if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_ASN) return null;
  return String(n); // drops leading zeros
}

function normaliseCountry(v: string | null | undefined): string | null {
  const s = trimOrNull(v);
  if (!s) return null;
  // ISO-2 is what the routing registries publish and what the column documents.
  // Anything else is passed through (legacy edge rows carried full country
  // names) but bounded, so a junk value can never become an unbounded facet key.
  return /^[A-Za-z]{2}$/.test(s) ? s.toUpperCase() : s.slice(0, 64);
}

/** NaN-safe: an unparseable score must degrade to `lo`, never poison the row. */
function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

// ─────────────────────────────────────────────────────────────────────────────
// The classifier
// ─────────────────────────────────────────────────────────────────────────────

type RuleHit = { type: OrgType; why: string; tier: RuleTier };

function matchRules(orgText: string, ptrText: string): RuleHit | null {
  // Built once, not per rule: `${orgText} ${ptrText}` inside the loop rebuilt the
  // same string ~65 times per classification.
  const both = ptrText ? `${orgText} ${ptrText}`.trim() : orgText;

  for (const rule of RULES) {
    // Tier 2 is generic vocabulary, and `orgOnly` tier-1 brands are ordinary
    // hostname words — neither may see the PTR (see the header note and the
    // `orgOnly` doc). Only distinctive tier-1 brands are tested against both.
    const haystack = rule.tier === 1 && !rule.orgOnly ? both : orgText;
    // Guard on the JOINED string: `${orgText} ${ptrText}` is never falsy even
    // when both halves are empty, so the old `!haystack` check ran every regex
    // against a lone space.
    if (!haystack) continue;
    if (rule.re.test(haystack)) return { type: rule.type, why: rule.why, tier: rule.tier };
  }
  return null;
}

/**
 * Classify one network from whatever raw signals the resolver collected.
 *
 * The verdict is deliberately conservative: everything that is not clearly an
 * organisation is reported as the network it actually is, with `companyName`
 * and `companyDomain` forced to null so no downstream surface can accidentally
 * present an ISP or a cloud provider as an account.
 *
 * `confidence` answers exactly one question — "how sure are we that this is a
 * real, identifiable organisation?" — so non-identifiable verdicts score LOW by
 * construction, even when we are extremely sure they are, say, Comcast.
 */
export function classifyOrg(signals: OrgSignals): OrgResolution {
  const asn = normaliseAsn(signals.asn);
  const asnOrgRaw = trimOrNull(signals.asnOrg);
  const ispRaw = trimOrNull(signals.isp);
  const country = normaliseCountry(signals.country);
  const ptr = analysePtr(signals.ptrHost);

  // An edge-supplied ISP string, when a caller has one, is treated as
  // a stand-in for the AS org so the network still classifies instead of going
  // 'unknown'.
  const orgName = cleanOrgName(asnOrgRaw) ?? cleanOrgName(ispRaw);
  const orgText = [asnOrgRaw, ispRaw].filter((v): v is string => v != null).join(' ').toLowerCase();
  const ptrText = ptr.host ?? '';

  const reasons: string[] = [];
  if (asn) reasons.push(`AS${asn}${orgName ? ` — ${orgName}` : ''}`);
  else if (orgName) reasons.push(`Network operator "${orgName}"`);
  if (ptr.host) reasons.push(`Reverse DNS: ${ptr.host}`);
  else reasons.push('No reverse-DNS record published for this address');

  const base = (
    orgType: OrgType,
    confidence: number,
    companyName: string | null,
    companyDomain: string | null,
  ): OrgResolution => ({
    orgType,
    companyName,
    companyDomain,
    asn,
    asnOrg: asnOrgRaw ?? ispRaw,
    ptrHost: ptr.host,
    country,
    confidence: clamp(confidence, 0, 95),
    reasons,
  });

  // ── 1. Apple iCloud Private Relay — must beat the Cloudflare/Akamai names ──
  const relayHaystack = `${orgText} ${ptrText}`.trim();
  const isPrivateRelay =
    (relayHaystack !== '' && PRIVATE_RELAY_SIGNATURES.some((re) => re.test(relayHaystack))) ||
    (orgText !== '' && PRIVATE_RELAY_ORG_ONLY_SIGNATURES.some((re) => re.test(orgText)));
  if (isPrivateRelay) {
    reasons.push(
      'Apple iCloud Private Relay egress — the address belongs to Cloudflare or Akamai but is operated on Apple\'s behalf, so the AS owner is NOT the visitor',
    );
    return base('vpn_proxy', 2, null, null);
  }

  // ── 2. Self-delegated institutional PTR — the strongest single signal ─────
  // A .edu / .gov zone can only be delegated to the institution itself, so it
  // outranks the AS owner (which may be a shared upstream or a cloud provider).
  if (ptr.isEducationTld || ptr.isGovernmentTld) {
    const type: OrgType = ptr.isEducationTld ? 'education' : 'government';
    reasons.push(
      type === 'education'
        ? 'PTR sits in an educational TLD (.edu / .ac.<cc>) delegated to the institution itself'
        : 'PTR sits in a government/military TLD (.gov / .mil) delegated to the agency itself',
    );
    const domain = ptr.domain ?? registrableDomain(ptr.host ?? '');
    // Normally the registry name IS the institution ("Massachusetts Institute of
    // Technology"), so keep it. The exception is a shared research backbone: on
    // AS786/JANET the org string is the NREN and the delegated zone is the real
    // university, and naming the lead "JANET" would file every Oxford visitor
    // under the backbone. Only then does the zone win.
    let name = orgName;
    // Tracks whether the registry name still describes THIS visitor. When the
    // backbone name is discarded below it stops being evidence for the
    // institution we are about to report, so it must not go on to earn the
    // scorer's "registry name reads corporate" bonus for a name we threw away.
    let registryNameStands = orgName;
    if (domain && (!orgName || NREN_UPSTREAM.test(orgText))) {
      name = nameFromDomain(domain) ?? orgName;
      if (orgName && name !== orgName) {
        registryNameStands = null;
        reasons.push(
          `AS organisation "${orgName}" is a shared research/education backbone — naming the institution that owns the delegated zone "${domain}" instead`,
        );
      }
    }
    // A .edu/.gov zone with no name behind it is a network we can categorise but
    // not act on. Scoring it 60-90 while `companyName` is null would let the
    // console count a nameless row as an identified account; branch 3 already
    // takes the same "matched the vocabulary, produced no lead" exit at 25.
    if (!name) {
      reasons.push('Institutional TLD, but neither the registry nor the delegated zone yielded a usable name');
      return base(type, 25, null, domain);
    }
    return base(type, scoreIdentifiable(registryNameStands, ptr, reasons, true), name, domain);
  }

  // ── 3. Dictionary rules, in precedence order ─────────────────────────────
  const hit = matchRules(orgText, ptrText);
  if (hit && hit.type !== 'business') {
    reasons.push(hit.tier === 1 ? hit.why : `${hit.why} (generic keyword match)`);

    if (hit.type === 'education' || hit.type === 'government') {
      const name = orgName ?? (ptr.domain ? nameFromDomain(ptr.domain) : null);
      if (name) return base(hit.type, scoreIdentifiable(orgName, ptr, reasons, false), name, ptr.domain);
      // Matched the vocabulary but produced no usable name — not actionable.
      return base(hit.type, 25, null, ptr.domain);
    }

    // Not an identifiable organisation. A tier-1 brand match is near-certain, so
    // confidence-in-a-company floors out; a tier-2 keyword could be a false
    // demotion of a real company, so it keeps a little residual doubt.
    if (hit.tier === 2) {
      reasons.push('Matched on a generic keyword only — a real company could be misfiled here');
    }
    return base(hit.type, hit.tier === 1 ? 4 : 15, null, null);
  }

  // ── 4. Residual: nothing in the dictionaries claimed this network ────────
  // A residential-shaped PTR is decisive on its own. The long tail of small
  // regional ISPs will never be in any hand-written list, but their auto-PTR
  // generators all produce the same shapes.
  if (ptr.isResidential) {
    reasons.push(
      `PTR "${ptr.host}" has the auto-generated shape of a residential access line (pool/dsl/cust/dyn/cable pattern) — treated as consumer broadband, not a company`,
    );
    return base('consumer_isp', 6, null, null);
  }

  if (orgName || ptr.domain) {
    const domain = ptr.domain;
    const name = orgName ?? (domain ? nameFromDomain(domain) : null);
    if (name) {
      reasons.push(
        orgName
          ? 'AS organisation matched none of the ISP / carrier / hosting / VPN dictionaries — treated as a corporate netblock'
          : 'Company name derived from the self-delegated PTR domain (registry gave no usable org name)',
      );
      return base('business', scoreIdentifiable(orgName, ptr, reasons, false), name, domain);
    }
  }

  reasons.push('No AS organisation and no usable reverse DNS — nothing to identify');
  return base('unknown', 0, null, null);
}

/**
 * Confidence for the identifiable types (business / education / government).
 *
 * Earned, not constant — each clause below corresponds to a specific piece of
 * evidence and pushes a matching string into `reasons[]` so the admin console
 * can render "why we think this" verbatim:
 *
 *   PTR domain agrees with the AS org name  → ~90  (owns the space AND the DNS)
 *   PTR on a self-delegated domain, no match→ ~75  (owns the DNS at least)
 *   clean corporate AS org name, no PTR     → ~65  (registry only)
 *   thin org name only                      → ~55
 *   generic / auto-generated PTR            → hard penalty
 *
 * `institutionalProof` is the .edu/.gov TLD bonus — a delegated institutional
 * zone is as close to proof of identity as public data gets.
 */
function scoreIdentifiable(
  orgName: string | null,
  ptr: PtrAnalysis,
  reasons: string[],
  institutionalProof: boolean,
): number {
  let confidence = 40;

  if (orgName && looksCorporate(orgName)) {
    confidence += 25;
    reasons.push(`Registry name "${orgName}" reads as a corporate/institutional entity`);
  } else if (orgName) {
    confidence += 15;
    reasons.push(`Registry name "${orgName}" is thin — single token, weak evidence on its own`);
  } else {
    confidence -= 5;
    reasons.push('Registry published no usable organisation name');
  }

  if (ptr.domain) {
    if (orgName && orgAgreesWithDomain(orgName, ptr.domain)) {
      confidence += 25;
      reasons.push(
        `PTR domain "${ptr.domain}" agrees with the AS organisation name — the same entity owns both the address space and the DNS zone`,
      );
    } else {
      confidence += 10;
      reasons.push(
        `PTR domain "${ptr.domain}" is self-delegated (not an ISP or cloud zone), but does not obviously match the registry name`,
      );
    }
  } else if (ptr.isResidential) {
    confidence -= 30;
    reasons.push(`PTR "${ptr.host}" has a residential auto-generated shape — weak company evidence`);
  } else if (ptr.isSharedInfra) {
    confidence -= 20;
    reasons.push(`PTR sits in a shared ISP/cloud DNS zone — identifies the provider, not the visitor`);
  } else if (ptr.isGeneric) {
    confidence -= 15;
    reasons.push(`PTR "${ptr.host}" is an auto-generated per-IP hostname — carries no company signal`);
  } else if (!ptr.host) {
    // No penalty: plenty of well-run corporate netblocks simply publish no PTR.
    // Absence of evidence is not evidence — it just earns no bonus.
    reasons.push('No PTR to corroborate the registry name — registry evidence only');
  }

  if (institutionalProof) {
    confidence += 25;
  }

  return clamp(confidence, 5, 95);
}
