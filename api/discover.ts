export interface DiscoverSourceInput {
  id: number;
  kind: 'youtube_channel' | 'rss' | 'podcast' | 'search_query';
  name: string;
  url: string;
}

export interface DiscoveredItem {
  source_id: number;
  kind: 'sermon' | 'worship' | 'article' | 'devotional';
  title: string;
  url: string;
  external_id: string | null;
  description: string | null;
  duration_min: number | null;
  tags: string[];
  ai_score: number;
  published_at: string | null;
}

function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function extractTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = xml.match(re);
  if (!match) return null;
  return decodeEntities(
    match[1]
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function extractAttr(xml: string, tag: string, attr: string): string | null {
  const re = new RegExp(`<${tag}[^>]*\\b${attr}=["']([^"']+)["'][^>]*>`, 'i');
  const match = xml.match(re);
  return match ? decodeEntities(match[1].trim()) : null;
}

async function resolveFeedUrl(rawUrl: string, kind: string): Promise<string> {
  const trimmed = rawUrl.trim();
  if (trimmed.includes('youtube.com/feeds/videos.xml')) return trimmed;

  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${trimmed}`;
  }

  const chMatch = trimmed.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})/i);
  if (chMatch) {
    return `https://www.youtube.com/feeds/videos.xml?channel_id=${chMatch[1]}`;
  }

  if (kind === 'youtube_channel' || trimmed.startsWith('@') || trimmed.includes('youtube.com/@')) {
    const pageUrl = trimmed.startsWith('@')
      ? `https://www.youtube.com/${trimmed}`
      : trimmed;
    const res = await fetch(pageUrl, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; ImFreeFeedResolver/1.0)' },
    });
    if (res.ok) {
      const html = await res.text();
      const rssLink = html.match(
        /https:\/\/www\.youtube\.com\/feeds\/videos\.xml\?channel_id=UC[a-zA-Z0-9_-]+/,
      );
      if (rssLink) return rssLink[0];
      const extId = html.match(/"externalId":"(UC[a-zA-Z0-9_-]{20,})"/);
      if (extId) {
        return `https://www.youtube.com/feeds/videos.xml?channel_id=${extId[1]}`;
      }
    }
  }

  return trimmed;
}

function heuristicScore(
  title: string,
  description: string | null,
  sourceKind: string,
): {
  score: number;
  kind: 'sermon' | 'worship' | 'article' | 'devotional';
  tags: string[];
} {
  const combined = `${title} ${description ?? ''}`.toLowerCase();

  let kind: 'sermon' | 'worship' | 'article' | 'devotional' =
    sourceKind === 'youtube_channel' || sourceKind === 'podcast' ? 'sermon' : 'article';

  if (/\b(worship|hymn|praise|acoustic|choir|psalm song|lyric)\b/.test(combined)) {
    kind = 'worship';
  } else if (/\b(devotional|meditation|morning prayer|daily bread|quiet time)\b/.test(combined)) {
    kind = 'devotional';
  }

  const tagMap: Array<[string, RegExp]> = [
    ['scripture', /\b(bible|scripture|gospel|psalm|proverbs|romans|john|jesus|christ)\b/],
    ['prayer', /\b(pray|prayer|intercession|stillness)\b/],
    ['worship', /\b(worship|praise|hymn|adoration)\b/],
    ['holiness', /\b(purity|holiness|temptation|self-control|sin|repentance|freedom)\b/],
    ['faith', /\b(faith|trust|hope|grace|peace|suffering)\b/],
    ['wisdom', /\b(wisdom|discipleship|marriage|work|stewardship)\b/],
  ];

  const tags: string[] = [];
  for (const [tag, regex] of tagMap) {
    if (regex.test(combined)) tags.push(tag);
  }

  let score = 7.5;
  if (tags.length >= 2) score += 0.8;
  if (/\b(sermon|exposition|chapter|verse|epistle|gospel)\b/.test(combined)) score += 0.5;
  if (/\b(shocking|destroyed|exposed|drama|reacts|clickbait|outrage|scandal)\b/.test(combined)) {
    score -= 4.0;
  }
  if (title === title.toUpperCase() && title.length > 20) {
    score -= 1.0;
  }

  return {
    score: Math.round(Math.min(9.5, Math.max(2, score)) * 10) / 10,
    kind,
    tags: tags.slice(0, 4),
  };
}

export async function discoverFromSources(sources: DiscoverSourceInput[]): Promise<{
  items: DiscoveredItem[];
  resolvedUrls: Record<number, string>;
}> {
  const items: DiscoveredItem[] = [];
  const resolvedUrls: Record<number, string> = {};

  for (const source of sources.slice(0, 10)) {
    if (source.kind === 'search_query') continue;
    try {
      const feedUrl = await resolveFeedUrl(source.url, source.kind);
      if (feedUrl !== source.url) {
        resolvedUrls[source.id] = feedUrl;
      }

      const resp = await fetch(feedUrl, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; ImFreeReader/1.0)' },
      });
      if (!resp.ok) continue;
      const xml = await resp.text();

      const isAtom = /<entry[\s>]/i.test(xml);
      const blocks =
        xml.match(isAtom ? /<entry[\s\S]*?<\/entry>/gi : /<item[\s\S]*?<\/item>/gi) ?? [];

      for (const block of blocks.slice(0, 5)) {
        const title = extractTag(block, 'title');
        const link = isAtom
          ? extractAttr(block, 'link', 'href') ?? extractTag(block, 'link')
          : extractTag(block, 'link');
        if (!title || !link) continue;
        // Skip YouTube Shorts URLs to keep content substantive and non-addictive
        if (link.includes('/shorts/')) continue;

        let ytId = extractTag(block, 'yt:videoId');
        if (!ytId && link.includes('youtube.com/watch')) {
          try {
            ytId = new URL(link).searchParams.get('v');
          } catch {
            ytId = null;
          }
        }

        const description =
          extractTag(block, 'media:description') ??
          extractTag(block, 'description') ??
          extractTag(block, 'summary');
        const pubRaw =
          extractTag(block, 'published') ??
          extractTag(block, 'pubDate') ??
          extractTag(block, 'updated');
        const published_at =
          pubRaw && !Number.isNaN(Date.parse(pubRaw)) ? new Date(pubRaw).toISOString() : null;

        const scored = heuristicScore(title, description, source.kind);
        items.push({
          source_id: source.id,
          kind: scored.kind,
          title: title.slice(0, 240),
          url: link,
          external_id: ytId,
          description: description ? description.slice(0, 500) : null,
          duration_min: null,
          tags: scored.tags,
          ai_score: scored.score,
          published_at,
        });
      }
    } catch {
      // Skip unreachable feed cleanly
    }
  }

  return { items: items.slice(0, 25), resolvedUrls };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {};
    const sources = Array.isArray(body.sources) ? (body.sources as DiscoverSourceInput[]) : [];
    const result = await discoverFromSources(sources);
    return res.status(200).json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Discovery sync failed' });
  }
}
