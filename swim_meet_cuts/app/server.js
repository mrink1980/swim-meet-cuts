// Drop Zone (formerly Swim Meet Cuts) — Home Assistant app server.
// Serves the phone app, stores swimmers/times/meets in /data, and (if an API key
// is configured) asks Claude to turn a coach's email into a meet schedule.
// No npm dependencies: Node 18+ only.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8099);
const DATA_DIR = process.env.DATA_DIR || '/data';
const DB_FILE = path.join(DATA_DIR, 'swimcuts.json');
const OPTIONS_FILE = path.join(DATA_DIR, 'options.json');
const PUBLIC = path.join(__dirname, 'public');
const SEED = path.join(__dirname, 'seed.json');
const API_URL = process.env.CLAUDE_API_URL || 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';

// ---------- options (set in the add-on's Configuration tab) ----------
function readOptions() {
  try { return JSON.parse(fs.readFileSync(OPTIONS_FILE, 'utf8')); } catch { return {}; }
}
const opts = readOptions();
const API_KEY = (opts.anthropic_api_key || process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = (opts.model || process.env.CLAUDE_MODEL || 'claude-haiku-5-5').trim();

// ---------- storage: one JSON file, written atomically ----------
function load() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch {
    let seed = { swimmers: {}, meets: {}, overrides: {} };
    try { seed = JSON.parse(fs.readFileSync(SEED, 'utf8')); } catch {}
    save(seed);
    return seed;
  }
}
function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
let db = load();
const state = () => ({
  swimmers: Object.values(db.swimmers),
  meets: Object.values(db.meets),
  overrides: db.overrides || {},
  ai: !!API_KEY,
});

// ---------- helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.js': 'text/javascript' };
function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
function readBody(req, limit = 200_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('Bad JSON')); } });
    req.on('error', reject);
  });
}
const validId = id => /^[A-Za-z0-9_-]{1,64}$/.test(id);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s);

// ---------- Claude: coach email -> meet JSON ----------
function emailPrompt(text, firstDay) {
  return `You turn a swim coach's email about one swim meet into JSON. Return ONLY JSON of this shape, no other text: {"name":string,"venue":string,"address":string,"arriveBeforeMin":number|null,"days":[{"date":"YYYY-MM-DD","sessions":[{"label":string,"kind":"trials"|"finals"|"session","minAge":number|null,"maxAge":number|null,"warmup":"HH:MM"|null,"start":"HH:MM"|null,"end":"HH:MM"|null}]}],"finalsRules":[{"minAge":number|null,"maxAge":number|null,"text":string}],"reminders":[string]}.
Rules: times are 24-hour. "13 & Over" means minAge 13, maxAge null; "12 & Under" means maxAge 12; "All Ages" means both null; "13/14" means 13 to 14; "10 & Under" maxAge 10; "15 & Over" minAge 15. The meet's first day is ${firstDay}; when the email names weekdays, map each to its date on or after that day. arriveBeforeMin is how many minutes before warm-up swimmers should arrive. Keep reminders short. Use null where the email does not say. Do not invent anything.
Email:
"""
${text}
"""`;
}
async function parseEmail(text, firstDay) {
  const r = await fetch(API_URL, {
    method: 'POST',
    headers: { 'authorization': `Bearer ${API_KEY}`, 'anthropic-version': API_VERSION, 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 4000, messages: [{ role: 'user', content: emailPrompt(text, firstDay) }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j?.error?.message || `Claude API error ${r.status}`;
    throw Object.assign(new Error(r.status === 401 ? 'The API key was rejected. Check it in the add-on configuration.' : msg), { status: 502 });
  }
  const out = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw Object.assign(new Error('Claude did not return a schedule.'), { status: 502 });
  const meet = JSON.parse(m[0]);
  if (!Array.isArray(meet.days)) throw Object.assign(new Error('Could not find a schedule in that email.'), { status: 422 });
  return meet;
}

// ---------- CT Swimming FAST times database ----------
// Looked up only when someone taps a button in the app (personal use, no polling).
const FAST = 'https://fast.ctswim.org/CTNet/';
const FAST_UA = 'DropZone/1.3 (personal family app; Home Assistant)';
const unent = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const strip = s => unent(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
const hidden = (h, n) => { const m = h.match(new RegExp(`name="${n}"[^>]*value="([^"]*)"`)); return m ? unent(m[1]) : ''; };
async function fastGet(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { 'user-agent': FAST_UA, ...(init.headers || {}) }, redirect: 'manual', signal: AbortSignal.timeout(20000) });
  return r;
}
async function fastSearch(last) {
  const page = await (await fastGet(FAST + 'DatabaseQuery.aspx?Opt=BT')).text();
  const fd = new FormData();
  for (const n of ['__VIEWSTATE', '__VIEWSTATEGENERATOR', '__EVENTVALIDATION']) fd.append(n, hidden(page, n));
  fd.append('ddl_SearchType', 'Last Name Starts With');
  fd.append('tb_SearchFor', last);
  fd.append('_ctl0', 'Search');
  const h = await (await fastGet(FAST + 'DatabaseQuery.aspx?Opt=BT', { method: 'POST', body: fd })).text();
  const out = [];
  const re = /name="SwimmerSelect" value="([^"]+)"[^>]*\/?>\s*<label[^>]*>([^<]*)<\/label>/g;
  let m;
  while ((m = re.exec(h))) {
    const label = unent(m[2]).trim();
    const lm = label.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    out.push({ fastId: unent(m[1]), name: lm ? lm[1] : label, club: lm ? lm[2] : '' });
  }
  return out;
}
const STROKE = { Freestyle: 'FR', Backstroke: 'BK', Breaststroke: 'BR', Butterfly: 'FL', 'Individual Medley': 'IM' };
const secs = t => { const m = String(t).match(/^(?:(\d+):)?(\d+(?:\.\d+)?)/); return m ? (m[1] ? +m[1] * 60 : 0) + parseFloat(m[2]) : null; };
const fmtT = x => { const m = Math.floor(x / 60), s = (x - m * 60).toFixed(2); return m ? `${m}:${s.padStart(5, '0')}` : s; };
async function fastBestTimes(fastId) {
  const r = await fastGet(FAST + 'BestTimes.aspx?id=' + encodeURIComponent(fastId));
  if (r.status !== 200) throw Object.assign(new Error('CT Swimming did not return best times for this swimmer.'), { status: 502 });
  const h = await r.text();
  const title = h.match(/Best Times Report[\s\S]*?<\/tr>\s*<tr[^>]*>([\s\S]*?)<\/tr>/);
  const times = {};
  for (const row of h.split(/<\/tr>/i)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(c => strip(c[1]));
    if (cells.length < 4) continue;
    const dm = cells[0].match(/^(\d+)Y$/); // short course yards only
    const ev = dm && STROKE[cells[1]] ? STROKE[cells[1]] + dm[1] : null;
    const x = secs(cells[2]);
    const d = cells[3].match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!ev || x == null) continue;
    const iso = d ? `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}` : '';
    if (!times[ev] || x < times[ev].x) times[ev] = { x, t: fmtT(x), d: iso };
  }
  return { times, who: title ? strip(title[1]) : '' };
}
async function fastSync(id) {
  const s = db.swimmers[id];
  if (!s) throw Object.assign(new Error('Swimmer not found'), { status: 404 });
  if (!s.fastId) throw Object.assign(new Error('Link this swimmer to CT Swimming first.'), { status: 400 });
  const { times } = await fastBestTimes(s.fastId);
  if (!Object.keys(times).length) throw Object.assign(new Error('No short course yard times found in CT Swimming for this swimmer.'), { status: 404 });
  const cur = { ...(s.times || {}) }, added = [], faster = [], keptOwn = [];
  for (const [ev, f] of Object.entries(times)) {
    const mine = cur[ev], mx = secs(mine?.t);
    if (mx == null) { cur[ev] = { t: f.t, d: f.d, src: 'fast' }; added.push(ev); }
    else if (f.x < mx - 0.001) { cur[ev] = { t: f.t, d: f.d, src: 'fast' }; faster.push(ev); }
    else if (f.x > mx + 0.001) keptOwn.push(ev);
    else if (mine.src !== 'fast' && !mine.d && f.d) cur[ev] = { ...mine, d: f.d, src: 'fast' };
  }
  db.swimmers[id] = { ...s, times: cur, fastSyncedAt: new Date().toISOString() };
  save(db);
  return { added, faster, keptOwn };
}

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    // Home Assistant ingress strips its /api/hassio_ingress/<token> prefix before
    // forwarding, and the page uses relative URLs, so paths here are plain.
    const parts = url.pathname.split('/').filter(Boolean);

    if (parts[0] === 'api') {
      const [, col, rawId] = parts;
      const id = rawId && decodeURIComponent(rawId);
      if (req.method === 'GET' && col === 'state') return send(res, 200, state());

      if ((col === 'swimmers' || col === 'meets') && id) {
        if (!validId(id)) return send(res, 400, { error: 'Bad id' });
        if (req.method === 'PUT') {
          const body = await readBody(req);
          if (col === 'swimmers' && (typeof body.name !== 'string' || !body.name.trim())) return send(res, 400, { error: 'Name required' });
          db[col][id] = { ...body, id };
          save(db); return send(res, 200, state());
        }
        if (req.method === 'DELETE') { delete db[col][id]; save(db); return send(res, 200, state()); }
      }
      if (col === 'fast-search' && req.method === 'GET') {
        const last = (url.searchParams.get('last') || '').trim();
        if (last.length < 2 || last.length > 40) return send(res, 400, { error: 'Enter at least 2 letters of the last name.' });
        try { return send(res, 200, { results: await fastSearch(last) }); }
        catch (e) { return send(res, 502, { error: 'Could not reach CT Swimming. Try again in a minute.' }); }
      }
      if (col === 'fast-sync' && id && req.method === 'POST') {
        if (!validId(id)) return send(res, 400, { error: 'Bad id' });
        try { const r = await fastSync(id); return send(res, 200, { ...state(), sync: r }); }
        catch (e) { return send(res, e.status || 502, { error: e.status ? e.message : 'Could not reach CT Swimming. Try again in a minute.' }); }
      }
      if (col === 'overrides' && req.method === 'PUT') {
        db.overrides = await readBody(req); save(db); return send(res, 200, state());
      }
      if (col === 'parse-email' && req.method === 'POST') {
        if (!API_KEY) return send(res, 400, { error: 'No Claude API key is configured.' });
        const { text, firstDay } = await readBody(req);
        if (typeof text !== 'string' || text.trim().length < 40) return send(res, 400, { error: 'Paste the email first.' });
        if (!isDate(firstDay)) return send(res, 400, { error: 'Pick the first day of the meet.' });
        try { return send(res, 200, await parseEmail(text.slice(0, 30000), firstDay)); }
        catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      return send(res, 404, { error: 'Not found' });
    }

    // static files
    const name = parts.length ? parts[parts.length - 1] : 'index.html';
    const file = path.join(PUBLIC, path.basename(name));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file)) {
      // Unknown path: send the app (keeps ingress and bookmarks working).
      res.writeHead(200, { 'content-type': MIME['.html'] }); return fs.createReadStream(path.join(PUBLIC, 'index.html')).pipe(res);
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    send(res, 500, { error: e.message || 'Server error' });
  }
});
server.listen(PORT, () => console.log(`Drop Zone on port ${PORT} — email reader ${API_KEY ? 'ON (' + MODEL + ')' : 'OFF (no API key)'}`));
