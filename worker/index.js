import { parseMedal, isAlias } from '../shared/medal.js';

const json = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
const alphabet = '23456789abcdefghjkmnpqrstuvwxyz';
function code() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), n => alphabet[n % alphabet.length]).join('');
}
function result(row, env, existing) {
  return { url: env.PUBLIC_URL.replace(/\/$/, '') + '/' + row.code, code: row.code, existing, clicks: row.clicks };
}
async function create(request, env) {
  const raw = await request.text();
  if (raw.length > 4096) return json({error:'Request too large'}, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({error:'Invalid JSON'}, 400); }
  const clip = parseMedal(body?.url);
  if (!clip) return json({error:'Use a valid HTTPS Medal clip URL.'}, 400);
  const alias = body.alias;
  if (alias != null && !isAlias(alias)) return json({error:'Alias must be 3–32 letters, numbers, dashes or underscores.'}, 400);
  const existing = () => env.DB.prepare('SELECT code, clicks FROM clips WHERE clip_key = ?').bind(clip.key).first();
  let row = await existing();
  if (row) {
    if (alias && alias !== row.code) return json({error:'This clip already has a short link: ' + result(row, env, true).url}, 409);
    return json(result(row, env, true));
  }
  for (let i = 0; i < 10; i++) {
    const chosen = alias || code();
    const inserted = await env.DB.prepare('INSERT OR IGNORE INTO clips (code, clip_key, destination) VALUES (?, ?, ?)').bind(chosen, clip.key, clip.destination).run();
    if (inserted.meta.changes === 1) return json(result({code:chosen, clicks:0}, env, false), 201);
    row = await existing();
    if (row) {
      if (alias && alias !== row.code) return json({error:'This clip already has a short link: ' + result(row, env, true).url}, 409);
      return json(result(row, env, true));
    }
    if (alias) return json({error:'That alias is already taken.'}, 409);
  }
  return json({error:'Could not allocate a code. Please retry.'}, 503);
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path === '/health' && request.method === 'GET') return json({ok:true});
      if (path.startsWith('/api/')) {
        if (!env.API_KEY || request.headers.get('Authorization') !== 'Bearer ' + env.API_KEY) return json({error:'Unauthorized'}, 401);
        if (path === '/api/shorten' && request.method === 'POST') return await create(request, env);
        const stats = path.match(/^\/api\/stats\/([a-zA-Z0-9_-]{3,32})$/);
        if (stats && request.method === 'GET') {
          const row = await env.DB.prepare('SELECT code, clicks FROM clips WHERE code = ?').bind(stats[1]).first();
          return row ? json(result(row, env, true)) : json({error:'Link not found'}, 404);
        }
        return json({error:'Not found'}, 404);
      }
      if (!['GET','HEAD'].includes(request.method)) return json({error:'Method not allowed'}, 405);
      if (path === '/') return new Response('ClipRelay — Medal clip redirects.\nPaste a clip in your configured Discord channel to shorten it.', {headers:{'Content-Type':'text/plain; charset=utf-8'}});
      const short = path.match(/^\/([A-Za-z0-9_-]{3,32})\/?$/);
      if (!short || !isAlias(short[1])) return json({error:'Clip not found'}, 404);
      const found = await env.DB.prepare('SELECT destination FROM clips WHERE code = ?').bind(short[1]).first();
      if (!found || !parseMedal(found.destination)) return json({error:'Clip not found'}, 404);
      if (request.method === 'GET') {
        await env.DB.prepare('UPDATE clips SET clicks = clicks + 1 WHERE code = ?').bind(short[1]).run();
      }
      return new Response(null, {status:302, headers:{Location:found.destination, 'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer'}});
    } catch {
      return json({error:'Service temporarily unavailable'}, 503);
    }
  }
};
