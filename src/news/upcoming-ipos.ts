import { parseRss, type Headline } from "./google-news";

export type IpoBoard = "Main Market" | "ACE Market" | "LEAP Market";
export type IpoStage = "launched" | "preparing" | "delayed" | "listed";

export type ClassifiedIpoHeadline = Headline & {
  company: string | null;
  board: IpoBoard | null;
  stage: IpoStage;
  offerPrice: string | null;
  amountToRaise: string | null;
  listingDate: string | null;
};

export type IpoEntry = {
  id: string;
  company: string;
  board: IpoBoard | null;
  stage: IpoStage;
  offerPrice: string | null;
  amountToRaise: string | null;
  listingDate: string | null;
  latestPublishedAt: string | null;
  headline: Headline;
  moreHeadlines: Headline[];
};

export type UpcomingIposFeed = {
  fetchedAt: string;
  upcoming: IpoEntry[];
  delayed: IpoEntry[];
  recentDebuts: IpoEntry[];
  error: string | null;
};

const WINDOW = "when:30d";
const TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { until: number; value: Headline[] }>();

const IPO_SIGNAL = /\b(ipo|initial public offering|prospectus|underwrit\w*|oversubscribed|subscribed\s+\d|fully subscribed|ace[\s-]market|main[\s-]market|leap[\s-]market)\b/i;
const IPO_ACTION = /\b(ipo|initial public offering|prospectus|underwrit\w*|oversubscribed|subscribed|debuts?|listings?)\b/i;
const EXCLUDE_PATTERNS = [
  /^how to (?:invest|apply|buy)\b/i,
  /^ipo watch\b/i,
  /\b(?:values|overvalued|undervalued|target price|fair value|initiates coverage)\b/i,
  /\b(?:post-ipo|months after ipo|year after ipo)\b/i,
  /\b(?:listing transfer|transfer (?:its |the )?listing)\s+to\b/i,
  /^bursa malaysia(?:'s|’s) class of \d{4}\b/i,
  /\bbursa malaysia\s+(?:targets|expects|sees|records|leads|aims for|logs|posts)\b.*\b(?:ipos?|listings?)\b/i,
  /\b(?:malaysia(?:'s|’s)?|bursa)\s+(?:ipo|new\s+listing)\s+(?:pipeline|market|volume|activity|outlook|boom|count)\b/i,
];

const DELAYED_PATTERN = /\b(delays?|postpones?|puts?\b.*\bon hold|on hold|shelves?|withdraws?|defers?|halts?|cancels?)\b/i;
const AHEAD_OF_DEBUT = /\b(?:ahead of\b.*\b(?:debut|listing)|(?:will|to|set to|slated to|scheduled to|expected to)\s+(?:debut|list))\b/i;
const LISTED_PATTERN = /\b(ends?|closes?|opens?|debuts?|makes?|marks?|sinks?|falls?|rises?|gains?|surges?|slips?|dips?|stumbles?|jumps?|holds?|extends?|rebounds?|soars?|tumbles?|edges?)\b.*\b(debut|first day)\b|\bdebuts\s+(?:at|on|with|higher|lower|flat|up|down)\b|\b(?:on|in|after)\s+(?:its\s+|a\s+|weak\s+|strong\s+|flat\s+)?(?:bursa\s+malaysia|ace\s+market|main\s+market|leap\s+market)?\s*debut\b/i;
const LAUNCHED_PATTERN = /\b(oversubscribed|fully subscribed|subscribed\s+\d|launches?|unveils?\s+prospectus|prices?|lowers?\s+ipo\s+price|sets?\b.*\bipo\b|prospectus|retail\s+price|ipo\s+at\s+(?:rm\s*\d|\d+(?:\.\d+)?\s*sen))\b/i;

const LEADING_DESCRIPTORS = new RegExp(
  "^(?:" +
    "(?:ace|main|leap)[\\s-]market[\\s-]bound\\s+|" +
    "[\\p{L}&/-]+(?:\\s+[\\p{L}&/-]+){0,3}\\s+(?:firm|company|developer|retailer|agency|maker|manufacturer|provider|operator|specialist|recycler)\\s+" +
  ")+",
  "iu",
);

const VERB_SPLIT = new RegExp(
  "(?:" +
    "['’]s?\\s+(?:(?:ace|main|leap)\\s+market\\s+|bursa\\s+malaysia\\s+)?(?:ipo|listing|debut|public tranche)\\b|" +
    ",\\s+(?:which|records?)\\b|" +
    "\\s+\\b(?:outperforms?|underperforms?)\\s+(?:on|in)\\s+(?:(?:ace|main|leap)\\s+market\\s+)?debut\\b|" +
    "\\s+\\bpowers? up for\\b|" +
    "\\s+\\b(?:sets?|prices?|launches?|unveils?|lowers?|inks?|signs?|seals?|adds?|gets?|formalises?|formalizes?|files?|proposed|posts?|logs?|reports?|aims?|plans?|targets?|expects?|seeks?|hopes?|eyes\\s+(?:ace|main|leap|bursa|ipo|listing|rm)|delays?|postpones?|puts?|shelves?|withdraws?|defers?|to\\s+raise|to\\s+launch|to\\s+list|ends?|closes?|opens?|debuts?|makes?|marks?|sinks?|falls?|rises?|gains?|surges?|slips?|dips?|stumbles?|jumps?|holds?|extends?|rebounds?|soars?|tumbles?|ipo|ace\\s+market|main\\s+market|leap\\s+market)\\b" +
  ")",
  "i",
);

export function ipoFeedUrl(window = WINDOW) {
  const q = `("Bursa Malaysia" OR "ACE Market" OR "Main Market" OR "LEAP Market") (IPO OR prospectus OR "initial public offering") ${window}`;
  return `https://news.google.com/rss/search?${new URLSearchParams({ q, hl: "en-MY", gl: "MY", ceid: "MY:en" })}`;
}

export function detectBoard(title: string): IpoBoard | null {
  if (/\bmain[\s-]market\b/i.test(title)) return "Main Market";
  if (/\bace[\s-]market\b/i.test(title)) return "ACE Market";
  if (/\bleap[\s-]market\b/i.test(title)) return "LEAP Market";
  return null;
}

export function detectStage(title: string): IpoStage {
  if (DELAYED_PATTERN.test(title)) return "delayed";
  if (!AHEAD_OF_DEBUT.test(title) && LISTED_PATTERN.test(title)) return "listed";
  if (LAUNCHED_PATTERN.test(title)) return "launched";
  return "preparing";
}

export function extractOfferPrice(title: string): string | null {
  const m = title.match(/\b(?:at|priced at|ipo price (?:at|to))\s+(RM\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*sen)\b/i);
  if (!m) return null;
  const raw = m[1].trim();
  if (/^rm/i.test(raw)) return raw.replace(/^rm\s*/i, "RM");
  return raw.replace(/\s*sen$/i, " sen");
}

export function extractAmountToRaise(title: string): string | null {
  const m = title.match(
    /\b(?:raise|after)\s+(?:up to\s+|over\s+|nearly\s+|some\s+|about\s+)?(RM\s*\d+(?:\.\d+)?\s*(?:bil(?:lion)?|bn|mil(?:lion)?|mln|m|b))\b/i,
  );
  if (!m) return null;
  return m[1]
    .replace(/^rm\s*/i, "RM")
    .replace(/\s*(?:billion|bil|bn|b)$/i, " bil")
    .replace(/\s*(?:million|mil|mln|m)$/i, " mil");
}

export function extractListingDate(title: string): string | null {
  const m = title.match(
    /\b(?:ahead of|for|on|targets?|sets?)\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?)\s+(?:(?:main|ace|leap)[\s-]market\s+|bursa(?:\s+malaysia)?\s+)?(?:listing|debut)\b/i,
  );
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}

export function extractCompanyName(title: string): string | null {
  let text = title.trim();
  const colonIdx = text.indexOf(":");
  if (colonIdx > 0 && colonIdx <= 35) {
    const prefix = text.slice(0, colonIdx).trim();
    if (!/^(?:ipo|update|watch|bursa|market|breaking|exclusive|report|stock today|stocks? to watch)/i.test(prefix)) {
      text = prefix;
    } else {
      text = text.slice(colonIdx + 1).trim();
    }
  }
  text = text.replace(LEADING_DESCRIPTORS, "").trim();
  const split = text.split(VERB_SPLIT)[0]?.trim() ?? "";
  const cleaned = split.replace(/['’]s?$/i, "").replace(/[,;–—-]+$/, "").trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 55) return null;
  if (cleaned.split(/\s+/).length > 6) return null;
  if (/^(?:bursa malaysia|malaysia|the|a|an|regulator|sc|securities commission)$/i.test(cleaned)) return null;
  return cleaned;
}

export function companyKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/\b(berhad|bhd\.?|group|holdings?|corporation|corp\.?|asia|malaysia|\(m\))\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function isRelevantIpoHeadline(title: string): boolean {
  if (!IPO_SIGNAL.test(title) || !IPO_ACTION.test(title)) return false;
  return !EXCLUDE_PATTERNS.some((p) => p.test(title));
}

export function classifyIpoHeadlines(items: Headline[]): ClassifiedIpoHeadline[] {
  const seen = new Set<string>();
  return items
    .filter((h) => isRelevantIpoHeadline(h.title))
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""))
    .filter((h) => {
      const key = h.title.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((h) => {
      const stage = detectStage(h.title);
      return {
        ...h,
        company: extractCompanyName(h.title),
        board: detectBoard(h.title),
        stage,
        offerPrice: stage === "listed" ? null : extractOfferPrice(h.title),
        amountToRaise: extractAmountToRaise(h.title),
        listingDate: extractListingDate(h.title),
      };
    });
}

function resolveGroupStage(items: ClassifiedIpoHeadline[]): IpoStage {
  // Items are already sorted newest first.
  const newest = items[0];
  const latestListed = items.find((i) => i.stage === "listed");
  if (latestListed) return "listed";
  if (newest.stage === "delayed") return "delayed";
  if (items.some((i) => i.stage === "launched")) return "launched";
  if (items.some((i) => i.stage === "delayed")) return "delayed";
  return "preparing";
}

function pickDisplayCompany(items: ClassifiedIpoHeadline[]): string {
  const names = items.map((i) => i.company).filter((c): c is string => Boolean(c));
  if (!names.length) return items[0].title;
  // Prefer the cleanest, most specific name (longest up to 32 chars, breaking ties by newest).
  return names.reduce((best, cur) => (cur.length > best.length && cur.length <= 32 ? cur : best), names[0]);
}

const GENERIC_ALIAS_WORDS = new Set([
  "capital", "resources", "industrial", "industries", "technologies", "technology",
  "solutions", "services", "engineering", "properties", "property", "international",
  "global", "ventures", "partners", "energy", "market", "shares", "price", "profit",
  "revenue", "growth", "expansion", "equity", "finance", "financial", "management",
]);

function isReitAliasMatch(stemA: string, stemB: string): boolean {
  const [short, long] = stemA.length <= stemB.length ? [stemA, stemB] : [stemB, stemA];
  const longWords = long.split(" ").filter(Boolean);
  if (longWords.length < 2 || short.includes(" ")) return false;
  const first = longWords[0];
  if (first.length < 3 || !short.startsWith(first)) return false;
  const rest = short.slice(first.length);
  if (rest === "") return true;
  const initials = longWords.slice(1).map((w) => w[0]).join("");
  return rest === initials || rest === `${initials}g` || rest === `${initials}h`;
}

function boardsCompatible(a: ClassifiedIpoHeadline[], b: ClassifiedIpoHeadline[]): boolean {
  const boardA = a.find((i) => i.board)?.board ?? null;
  const boardB = b.find((i) => i.board)?.board ?? null;
  return !boardA || !boardB || boardA === boardB;
}

function shouldMergeGroups(keyA: string, itemsA: ClassifiedIpoHeadline[], keyB: string, itemsB: ClassifiedIpoHeadline[]): boolean {
  if (keyA.startsWith("headline:") || keyB.startsWith("headline:")) return false;
  if (!boardsCompatible(itemsA, itemsB)) return false;
  if (keyA.endsWith(" reit") && keyB.endsWith(" reit")) {
    const stemA = keyA.slice(0, -5).trim();
    const stemB = keyB.slice(0, -5).trim();
    if (isReitAliasMatch(stemA, stemB)) return true;
  }
  const [shorter, longer, shorterItems] =
    keyA.length < keyB.length ? [keyA, keyB, itemsA] : [keyB, keyA, itemsB];
  if (shorter.length >= 3 && longer.startsWith(`${shorter} `)) {
    const extraWords = longer.slice(shorter.length + 1).split(" ").filter((w) => w.length >= 3);
    if (
      extraWords.length > 0 &&
      extraWords.every((w) => !GENERIC_ALIAS_WORDS.has(w)) &&
      extraWords.every((w) => {
        const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
        return shorterItems.some((i) => re.test(i.title));
      })
    ) {
      return true;
    }
  }
  return false;
}

export function groupIpoHeadlines(items: ClassifiedIpoHeadline[], limit = 15): Pick<UpcomingIposFeed, "upcoming" | "delayed" | "recentDebuts"> {
  const groups = new Map<string, ClassifiedIpoHeadline[]>();
  for (const item of items) {
    const key = item.company ? companyKey(item.company) : "";
    const groupKey = key.length >= 2 ? key : `headline:${item.link}`;
    const list = groups.get(groupKey);
    if (list) list.push(item);
    else groups.set(groupKey, [item]);
  }

  const merged: { id: string; keys: string[]; items: ClassifiedIpoHeadline[] }[] = [];
  for (const [key, list] of groups) {
    const match = merged.find((bucket) =>
      bucket.keys.some((existingKey) => shouldMergeGroups(existingKey, bucket.items, key, list)),
    );
    if (match) {
      match.keys.push(key);
      match.items.push(...list);
    } else {
      merged.push({ id: key, keys: [key], items: [...list] });
    }
  }

  const upcoming: IpoEntry[] = [];
  const delayed: IpoEntry[] = [];
  const recentDebuts: IpoEntry[] = [];

  for (const { id, items: group } of merged) {
    const sorted = [...group].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    const stage = resolveGroupStage(sorted);
    const primary = stage === "listed" ? sorted.find((item) => item.stage === "listed")! : sorted[0];
    const entry: IpoEntry = {
      id,
      company: pickDisplayCompany(sorted),
      board: sorted.find((i) => i.board)?.board ?? null,
      stage,
      offerPrice: sorted.find((i) => i.offerPrice)?.offerPrice ?? null,
      amountToRaise: sorted.find((i) => i.amountToRaise)?.amountToRaise ?? null,
      listingDate: sorted.find((i) => i.listingDate)?.listingDate ?? null,
      latestPublishedAt: sorted[0].publishedAt,
      headline: { title: primary.title, source: primary.source, link: primary.link, publishedAt: primary.publishedAt },
      moreHeadlines: sorted.filter((item) => item !== primary).slice(0, 4).map(({ title, source, link, publishedAt }) => ({ title, source, link, publishedAt })),
    };

    if (stage === "listed") recentDebuts.push(entry);
    else if (stage === "delayed") delayed.push(entry);
    else upcoming.push(entry);
  }

  const byStageAndDate = (a: IpoEntry, b: IpoEntry) => {
    if (a.stage !== b.stage) return a.stage === "launched" ? -1 : 1;
    return (b.latestPublishedAt ?? "").localeCompare(a.latestPublishedAt ?? "");
  };
  const byDate = (a: IpoEntry, b: IpoEntry) => (b.latestPublishedAt ?? "").localeCompare(a.latestPublishedAt ?? "");

  return {
    upcoming: upcoming.sort(byStageAndDate).slice(0, limit),
    delayed: delayed.sort(byDate).slice(0, 6),
    recentDebuts: recentDebuts.sort((a, b) => (b.headline.publishedAt ?? "").localeCompare(a.headline.publishedAt ?? "")).slice(0, 8),
  };
}

async function fetchIpoRss(url: string): Promise<Headline[]> {
  const hit = cache.get(url);
  if (hit && hit.until > Date.now()) return hit.value;
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    headers: { "User-Agent": "Mozilla/5.0 (Genesis Research personal feed reader)" },
  });
  if (!response.ok) throw new Error(`IPO news source returned ${response.status}`);
  const value = parseRss(await response.text());
  cache.set(url, { until: Date.now() + TTL_MS, value });
  return value;
}

export async function loadUpcomingIpos(fetcher = fetchIpoRss): Promise<UpcomingIposFeed> {
  const fetchedAt = new Date().toISOString();
  try {
    const items = await fetcher(ipoFeedUrl());
    const classified = classifyIpoHeadlines(items);
    const grouped = groupIpoHeadlines(classified);
    return { fetchedAt, ...grouped, error: null };
  } catch {
    return {
      fetchedAt,
      upcoming: [],
      delayed: [],
      recentDebuts: [],
      error: "Upcoming IPO news is unavailable right now. Try again later.",
    };
  }
}

export function resetIpoCacheForTests() {
  cache.clear();
}
