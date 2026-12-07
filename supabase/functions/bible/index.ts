// Supabase Edge Function: bible
// Proxies API.Bible requests so API_BIBLE_KEY stays server-side in production.
// Required secret: API_BIBLE_KEY

Deno.serve(async (req) => {
  const apiKey = Deno.env.get('API_BIBLE_KEY');
  if (!apiKey) {
    return new Response(JSON.stringify({ error: 'Missing API_BIBLE_KEY' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  const url = new URL(req.url);
  const targetPath = url.searchParams.get('path') || '/bibles?language=eng';
  const upstream = await fetch(`https://rest.api.bible/v1${targetPath}`, {
    headers: { 'api-key': apiKey },
  });

  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: { 'content-type': 'application/json' },
  });
});
