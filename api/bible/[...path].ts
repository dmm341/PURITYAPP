export default async function handler(req: any, res: any) {
  const apiKey = process.env.API_BIBLE_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Missing API_BIBLE_KEY environment variable' });
  }

  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  url.searchParams.delete('...path');
  url.searchParams.delete('path');

  const upstreamPath = url.pathname.replace(/^\/api\/bible/, '') || '/bibles';
  const query = url.searchParams.toString();
  const target = `https://rest.api.bible/v1${upstreamPath}${query ? `?${query}` : ''}`;

  const upstream = await fetch(target, {
    headers: { 'api-key': apiKey },
  });

  const body = await upstream.text();
  res.status(upstream.status);
  res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json');
  return res.send(body);
}
