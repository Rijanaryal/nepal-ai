const RONB_SOURCES = [
  { id: "ronb-home", name: "RONB Post", url: "https://www.ronbpost.com/" },
  { id: "ronb-news", name: "RONB Post News", url: "https://www.ronbpost.com/category/news/" },
];

const CACHE_MS = 5 * 60 * 1000;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_ITEMS = 18;
let cachedNews = [];
let cacheExpiresAt = 0;
let inFlight;

function decodeEntities(value = "") {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([a-f\d]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}

function cleanText(html = "") {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

/**
 * Normalize URLs copied from HTML/AI output and only allow RONB's own
 * article paths. Never allow an HTML closing-tag fragment into a link.
 */
function safeRonbUrl(value) {
  try {
    const raw = decodeEntities(String(value || ""))
      .trim()
      .replace(/&amp;/gi, "&")
      .replace(/[>"'`]+$/g, "")
      .replace(/\/+$/g, (slashes) => slashes.length > 1 ? "/" : slashes);

    if (!raw || /[<>]/.test(raw)) return null;

    const url = new URL(raw, "https://www.ronbpost.com/");
    if (
      url.protocol !== "https:" ||
      !["www.ronbpost.com", "ronbpost.com"].includes(url.hostname.toLowerCase()) ||
      url.username ||
      url.password
    ) return null;

    // Drop tracking parameters; keep the publisher's canonical article path.
    url.search = "";
    url.hash = "";

    const path = decodeURIComponent(url.pathname);
    if (
      path === "/" ||
      /\/(?:category|tag|author|page|feed)(?:\/|$)/i.test(path) ||
      /\.(?:jpg|jpeg|png|gif|webp|svg|pdf|mp4)$/i.test(path)
    ) return null;

    return url.href;
  } catch {
    return null;
  }
}

function extractPublishedDate(html) {
  // Prefer structured publication metadata over arbitrary nearby page text.
  const patterns = [
    /<time\b[^>]*datetime=["']([^"']+)["'][^>]*>/i,
    /<meta\b[^>]*(?:property|name)=["'](?:article:published_time|datePublished|pubdate)["'][^>]*content=["']([^"']+)["'][^>]*>/i,
    /<meta\b[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:article:published_time|datePublished|pubdate)["'][^>]*>/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (!match) continue;
    const date = new Date(match[1]);
    if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10).replace(/-/g, "/");
  }

  const text = cleanText(html);
  const match = text.match(/\b(20\d{2})[./-](0?[1-9]|1[0-2])[./-](0?[1-9]|[12]\d|3[01])\b/);
  if (!match) return null;
  return `${match[1]}/${match[2].padStart(2, "0")}/${match[3].padStart(2, "0")}`;
}

async function fetchRonbPage(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; NEPAL-AI-NewsReader/1.0)",
      Accept: "text/html,application/xhtml+xml",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`RONB Post returned HTTP ${response.status}`);
  const finalUrl = new URL(response.url || url);
  if (finalUrl.protocol !== "https:" || !["www.ronbpost.com", "ronbpost.com"].includes(finalUrl.hostname)) {
    throw new Error("RONB Post redirected outside its official domain");
  }
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_HTML_BYTES) throw new Error("RONB Post page is too large");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_HTML_BYTES) throw new Error("RONB Post page is too large");
  return bytes.toString("utf8");
}

function parseArticles(html, source) {
  const items = [];
  const seen = new Set();
  const anchorPattern = /<a\b([^>]*?)href\s*=\s*(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = anchorPattern.exec(html)) && items.length < MAX_ITEMS) {
    const url = safeRonbUrl(match[3]);
    const title = cleanText(match[5]);
    if (!url || title.length < 12 || title.length > 350 || seen.has(url)) continue;
    if (/^(read more|विस्तृतमा|थप पढ्नुहोस्|home|समाचार)$/i.test(title)) continue;

    const surroundingHtml = html.slice(
      Math.max(0, match.index - 900),
      Math.min(html.length, anchorPattern.lastIndex + 1100),
    );
    const summary = cleanText(surroundingHtml)
      .replace(title, " ")
      .replace(/^(?:Image|समाचार|अर्थतन्त्र|शिक्षा|विशेष|स्वास्थ्य|राजनीति|खेलकुद|मनोरञ्जन)\s*/i, "")
      .slice(0, 650);

    // Use structured date metadata first; fallback only to a valid full date.
    const dateText = extractPublishedDate(surroundingHtml);

    seen.add(url);
    items.push({
      id: `ronb:${url}`,
      source: source.name,
      title,
      summary: summary.length >= 35 ? summary : "Open the original RONB Post article for the full report.",
      url,
      dateText,
    });
  }
  return items;
}

export async function getLatestRonbNews({ force = false } = {}) {
  if (!force && Date.now() < cacheExpiresAt) return cachedNews;
  if (inFlight) return inFlight;

  inFlight = Promise.allSettled(RONB_SOURCES.map(async (source) => {
    const html = await fetchRonbPage(source.url);
    return parseArticles(html, source);
  }))
    .then((results) => {
      const collected = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      const unique = new Map();
      for (const item of collected) {
        if (!unique.has(item.url)) unique.set(item.url, item);
      }

      if (unique.size > 0) {
        cachedNews = [...unique.values()].slice(0, MAX_ITEMS);
        cacheExpiresAt = Date.now() + CACHE_MS;
        console.info(`RONB NEWS: Retrieved ${cachedNews.length} article links.`);
      } else {
        cacheExpiresAt = Date.now() + 60 * 1000;
        console.warn("RONB NEWS: No articles could be extracted; retaining cached news.");
      }
      return cachedNews;
    })
    .catch((error) => {
      console.error("RONB NEWS FETCH FAILED:", error);
      cacheExpiresAt = Date.now() + 60 * 1000;
      return cachedNews;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

export function buildRonbNewsSystemContext(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return `RONB POST LIVE NEWS STATUS: The official RONB Post pages could not be read right now. Do not invent headlines or claim you checked current news. Tell the user live RONB Post news is temporarily unavailable and provide https://www.ronbpost.com/. You may still answer general background questions.`;
  }

  const entries = items.slice(0, 12).map((item, index) => [
    `[${index + 1}] ${item.title}`,
    `Publisher: ${item.source}`,
    `Publication date: ${item.dateText || "not displayed by publisher"}`,
    `Summary/context: ${item.summary}`,
    `Original article URL (copy exactly; do not append punctuation, HTML tags, or extra characters): ${item.url}`,
  ].join("\n"));

  return `RONB POST LIVE NEPAL NEWS — RETRIEVED FROM THE PUBLISHER'S OFFICIAL WEBSITE:
Use only these retrieved headlines and summaries for claims about the latest RONB Post news. The surrounding page text may be incomplete, so do not present it as a complete article. Do not invent publication dates, quotes, figures, or details. Say when a summary is incomplete.
For each story, format the link as a normal Markdown link: [article title](EXACT_URL). Copy the exact URL from the Original article URL field. Never output raw HTML anchor tags, never append /> or other characters to the URL, and never alter the URL. Make clear that these are RONB Post reports, not independently verified facts.

${entries.join("\n\n")}`;
}

export function installRonbNewsRoutes(app) {
  app.get("/api/news/ronb", async (_request, response) => {
    try {
      const items = await getLatestRonbNews();
      response.setHeader("Cache-Control", "public, max-age=120");
      return response.json({
        source: "RONB Post",
        sourceUrl: "https://www.ronbpost.com/",
        items,
        checkedAt: new Date().toISOString(),
        stale: items.length > 0 && Date.now() >= cacheExpiresAt,
      });
    } catch (error) {
      console.error("RONB NEWS ROUTE FAILED:", error);
      return response.status(502).json({
        error: "RONB Post news could not be checked right now.",
        sourceUrl: "https://www.ronbpost.com/",
        items: cachedNews,
      });
    }
  });
}
