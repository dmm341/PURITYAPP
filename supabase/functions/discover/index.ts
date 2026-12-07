// Supabase Edge Function: discover
// Fetches active sources (YouTube channel RSS, RSS/Podcast feeds), deduplicates against
// content_items, scores candidates with Anthropic Claude, and inserts pending/approved items.
// Required Edge Function secrets:
//   SUPABASE_URL
//   SUPABASE_SECRET_KEY
//   ANTHROPIC_API_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

interface Source {
  id: number;
  kind: 'youtube_channel' | 'rss' | 'podcast' | 'search_query';
  name: string;
  url: string;
}

interface FeedCandidate {
  source_id: number;
  source_name: string;
  title: string;
  url: string;
  external_id: string | null;
  description: string | null;
  published_at: string | null;
}

const MAX_ITEMS_PER_RUN = 30;
const AUTO_APPROVE_SCORE = 8;

function extractTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = xml.match(re);
  if (!match) return null;
  return match[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAttr(xml: string, tag: string, attr: string): string | null {
  const re = new RegExp(`<${tag}[^>]*${attr}=["']([^"']+)["'][^>]*>`, 'i');
  const match = xml.match(re);
  return match ? match[1].trim() : null;
}

function parseFeed(xml: string, source: Source): FeedCandidate[] {
  const candidates: FeedCandidate[] = [];
  const isAtom = /<entry[\s>]/i.test(xml);
  const blocks = xml.match(isAtom ? /<entry[\s\S]*?<\/entry>/gi : /<item[\s\S]*?<\/item>/gi) ?? [];

  for (const block of blocks.slice(0, 10)) {
    const title = extractTag(block, 'title');
    const link = isAtom
      ? extractAttr(block, 'link', 'href') ?? extractTag(block, 'link')
      : extractTag(block, 'link');
    if (!title || !link) continue;

    const ytId = extractTag(block, 'yt:videoId');
    const description =
      extractTag(block, 'media:description') ??
      extractTag(block, 'description') ??
      extractTag(block, 'summary');
    const pubRaw =
      extractTag(block, 'published') ??
      extractTag(block, 'pubDate') ??
      extractTag(block, 'updated');
    const published_at = pubRaw && !Number.isNaN(Date.parse(pubRaw))
      ? new Date(pubRaw).toISOString()
      : null;

    candidates.push({
      source_id: source.id,
      source_name: source.name,
      title: title.slice(0, 240),
      url: link,
      external_id: ytId,
      description: description ? description.slice(0, 600) : null,
      published_at,
    });
  }

  return candidates;
}

async function scoreWithClaude(
  apiKey: string,
  candidate: FeedCandidate,
): Promise<{
  score: number;
  tags: string[];
  kind: 'sermon' | 'worship' | 'article' | 'devotional';
  duration_min: number | null;
}> {
  const prompt = `Evaluate this Christian spiritual content candidate for a personal distraction-free app.
Rate how Bible-centered, sound, and edifying it is (0 to 10), penalizing clickbait, outrage, or sensationalism.
Return JSON only with no markdown fences:
{"score": 0-10, "tags": ["tag1", "tag2"], "kind": "sermon|worship|article|devotional", "duration_min": number_or_null}

Channel/Source: ${candidate.source_name}
Title: ${candidate.title}
Description: ${candidate.description ?? 'N/A'}`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-3-5-haiku-latest',
      max_tokens: 200,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Anthropic API error: ${res.status}`);
  }

  const data = await res.json();
  const text: string = data?.content?.[0]?.text ?? '{}';
  const parsed = JSON.parse(text);
  const validKinds = ['sermon', 'worship', 'article', 'devotional'] as const;
  const kind = validKinds.includes(parsed.kind) ? parsed.kind : 'sermon';

  return {
    score: Math.min(10, Math.max(0, Number(parsed.score) || 5)),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).slice(0, 6) : [],
    kind,
    duration_min: typeof parsed.duration_min === 'number' ? Math.round(parsed.duration_min) : null,
  };
}

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const secretKey = Deno.env.get('SUPABASE_SECRET_KEY');
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY');

  if (!supabaseUrl || !secretKey || !anthropicKey) {
    return new Response(
      JSON.stringify({ error: 'Missing required server secrets.' }),
      { status: 500, headers: { 'content-type': 'application/json' } },
    );
  }

  const supabase = createClient(supabaseUrl, secretKey);

  const { data: sources, error: srcErr } = await supabase
    .from('sources')
    .select('id, kind, name, url')
    .eq('active', true);

  if (srcErr) {
    return new Response(JSON.stringify({ error: srcErr.message }), { status: 500 });
  }

  const allCandidates: FeedCandidate[] = [];
  for (const source of (sources ?? []) as Source[]) {
    if (source.kind === 'search_query') continue;
    try {
      const resp = await fetch(source.url);
      if (!resp.ok) continue;
      const xml = await resp.text();
      allCandidates.push(...parseFeed(xml, source));
    } catch {
      // Skip unreachable feeds without failing the whole run.
    }
  }

  if (allCandidates.length === 0) {
    return new Response(JSON.stringify({ inserted: 0 }), {
      headers: { 'content-type': 'application/json' },
    });
  }

  const urls = allCandidates.map((c) => c.url);
  const { data: existing } = await supabase
    .from('content_items')
    .select('url')
    .in('url', urls);

  const existingSet = new Set((existing ?? []).map((r: { url: string }) => r.url));
  const fresh = allCandidates
    .filter((c) => !existingSet.has(c.url))
    .slice(0, MAX_ITEMS_PER_RUN);

  let inserted = 0;
  for (const candidate of fresh) {
    try {
      const scored = await scoreWithClaude(anthropicKey, candidate);
      const status = scored.score >= AUTO_APPROVE_SCORE ? 'approved' : 'pending';
      const { error: insErr } = await supabase.from('content_items').insert({
        source_id: candidate.source_id,
        kind: scored.kind,
        title: candidate.title,
        url: candidate.url,
        external_id: candidate.external_id,
        description: candidate.description,
        duration_min: scored.duration_min,
        tags: scored.tags,
        ai_score: scored.score,
        status,
        published_at: candidate.published_at,
      });
      if (!insErr) inserted += 1;
    } catch {
      // Continue scoring remaining items.
    }
  }

  return new Response(JSON.stringify({ checked: fresh.length, inserted }), {
    headers: { 'content-type': 'application/json' },
  });
});
