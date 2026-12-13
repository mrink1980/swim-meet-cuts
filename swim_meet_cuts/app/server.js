// Swim Meet Cuts — Home Assistant add-on server.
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
server.listen(PORT, () => console.log(`Swim Meet Cuts on port ${PORT} — email reader ${API_KEY ? 'ON (' + MODEL + ')' : 'OFF (no API key)'}`));
