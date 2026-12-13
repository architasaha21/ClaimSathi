'use strict';
// ClaimSathi server: keeps the Gnani key server-side and orchestrates Prisma -> Evon -> Timbre.
const http = require('http');
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const WS = require('./ws');

const ENV_PATH = path.join(__dirname, '.env');

// ---- tiny .env loader (no dependencies) ----
try {
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env: fine */ }

let KEY = process.env.GNANI_API_KEY || '';
if (KEY === 'your-key-here') KEY = '';
const BASE = (process.env.GNANI_BASE_URL || 'https://api.vachana.ai').replace(/\/+$/, '');
const PORT = +process.env.PORT || 3000;
let VOICE = process.env.TTS_VOICE || 'Shivani';
const TZ = process.env.TZ_NAME || 'Asia/Kolkata';
const DAILY = +process.env.DAILY_LIMIT || 400;
let STT_CONTEXT = (process.env.STT_CONTEXT || 'on') !== 'off';

const KEYTERMS = ['policy number', 'registration', 'KA', 'MH', 'DL', 'TN', 'UP', 'GJ', 'RJ', 'WB', 'OD', 'bumper', 'mudguard',
  'headlight', 'windshield', 'insurance', 'claim', 'signal', 'third party', 'one one two'];
const TOPIC = 'Roadside motor insurance accident claim: policy number, Indian vehicle registration such as KA 05 MX 4321, time, place, damaged parts, other vehicle, injuries.';

const FIELD_HELP = {
  injuries: 'whether anyone is hurt', policy_number: 'the policy number (say it letter by letter and digit by digit)',
  vehicle_number: 'the vehicle registration number, like KA 05 MX 4321', incident_time: 'the time of the accident',
  location: 'where it happened (road, landmark or area)', damaged_parts: 'which parts of the vehicle are damaged',
  third_party: 'whether another vehicle or person was involved, and its number if known',
};

// ---- per-IP daily usage cap (protects a public demo) ----
const usage = new Map();
function allowed(ip) {
  const day = new Date().toISOString().slice(0, 10);
  const k = ip + day;
  const n = (usage.get(k) || 0) + 1;
  usage.set(k, n);
  if (usage.size > 5000) for (const key of usage.keys()) if (!key.endsWith(day)) usage.delete(key);
  return n <= DAILY;
}

function isLocalClient(req) {
  if (req.headers['x-forwarded-for']) return false;
  const addr = req.socket.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function writeEnvValues(updates) {
  let lines = [];
  try { lines = fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/); } catch { /* new .env */ }
  const seen = new Set();
  const next = lines.map((line) => {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (m && m[1] in updates) { seen.add(m[1]); return `${m[1]}=${updates[m[1]]}`; }
    return line;
  }).filter((l, i, arr) => !(i === arr.length - 1 && l === ''));
  for (const [k, v] of Object.entries(updates)) if (!seen.has(k)) next.push(`${k}=${v}`);
  fs.writeFileSync(ENV_PATH, next.join('\n') + '\n', 'utf8');
}

// ---- Gnani calls ----
async function gnaniError(r) {
  let msg = `Gnani API ${r.status}`;
  try { const j = await r.json(); msg = j?.error?.message || j?.detail?.message || j?.error?.type || msg; } catch { /* ignore */ }
  const e = new Error(msg); e.status = r.status; return e;
}

async function gnaniFetch(url, init, retries = 2) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, init);
    if ((r.status === 429 || r.status === 503) && attempt < retries) {
      const waitMs = 1200 * (attempt + 1);
      await new Promise((res) => setTimeout(res, waitMs));
      continue;
    }
    return r;
  }
}

async function prisma(wav, { sttContext = STT_CONTEXT } = {}) {
  const f = new FormData();
  f.append('audio_file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  f.append('model', 'prisma-v3.0');
  f.append('language_code', 'indic-auto');
  f.append('format', 'transcribe');
  if (sttContext) { f.append('keyterms', JSON.stringify(KEYTERMS)); f.append('topic', TOPIC); }
  const r = await gnaniFetch(`${BASE}/stt/v3`, { method: 'POST', headers: { 'X-API-Key-ID': KEY }, body: f });
  if (!r.ok) throw await gnaniError(r);
  const j = await r.json();
  return { transcript: (j.transcript || '').trim(), lang: j.detected_language_code || null };
}

async function evon(messages, { json = false, max = 500 } = {}) {
  const body = { model: 'evon-v3.5', messages, temperature: 0.05, max_tokens: max, reasoning_effort: 'none' };
  if (json) body.response_format = { type: 'json_object' };
  const go = () => gnaniFetch(`${BASE}/v1/chat/completions`, {
    method: 'POST', headers: { 'X-API-Key-ID': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  let r = await go();
  if (!r.ok && json && r.status === 400) { delete body.response_format; r = await go(); }
  if (!r.ok) throw await gnaniError(r);
  const j = await r.json();
  return j.choices?.[0]?.message?.content || '';
}

async function timbre(text, { voice = VOICE } = {}) {
  const chosen = L.TIMBRE_VOICES.includes(voice) ? voice : VOICE;
  const r = await gnaniFetch(`${BASE}/api/v1/tts/inference`, {
    method: 'POST', headers: { 'X-API-Key-ID': KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text, voice: chosen, model: 'timbre-v3.0', language: 'auto', speed: 1.0,
      audio_config: { sample_rate: 24000, num_channels: 1, sample_width: 2, encoding: 'linear_pcm', container: 'wav' },
    }),
  });
  if (!r.ok) throw await gnaniError(r);
  return Buffer.from(await r.arrayBuffer());
}

// ---- the claim brain ----
const EXTRACT_SYS = `You extract motor-insurance claim data from what a policyholder just said at a roadside. Input may be any Indian language, Hinglish or code-mixed, noisy, with spoken letters/digits.
STRICT GROUNDING RULE: Extract ONLY fields explicitly stated or corrected in THIS turn's "transcript". NEVER copy example formats, NEVER guess, and NEVER invent unmentioned values. Omit any field not mentioned in "transcript".
Return ONLY a JSON object:
{"updates":{...},"injury":"yes"|"no"|"unknown","confirmed":true|false,"resume":true|false,"lang":"hi"|"en"|"ta"|"te"|"kn"|"ml"|"mr"|"bn"|"gu"|"pa"}
"updates" holds ONLY fields the caller stated or corrected in THIS turn's transcript:
- policy_number: letters+digits only, no spaces (ONLY if caller spoke a policy/ID number).
- vehicle_number: Indian registration format "AA 00 BB 0000" (ONLY if caller spoke their own vehicle registration; if they mention another vehicle as third party, put that in third_party instead).
- incident_time: 24h "HH:MM" (ONLY if caller stated a time; resolve am/pm using "now").
- incident_date: "YYYY-MM-DD" (ONLY if caller mentioned aaj/kal/yesterday/a date, resolved using "now").
- location: short place text (ONLY if caller stated where it happened).
- damaged_parts: COMPLETE updated English array of damaged parts on the caller's vehicle, merging with current claim.damaged_parts (ONLY if damage is mentioned).
- third_party: "none" if caller says nobody else was involved, else short English description of the other vehicle/person incl. their plate if given (ONLY if mentioned).
- injuries: "yes" or "no" (ONLY if caller explicitly talks about whether anyone is hurt/injured).
Spoken IDs: spoken letters, "double N", "triple N", Hindi/English number words map to characters. "digit_hint" is a rough pre-normalisation of transcript; use it only to assist.
Corrections ("nahi, XX nahi, YY", "wrong, it was 10:15"): patch ONLY the corrected field based on its CURRENT value in "claim". Do not touch other fields.
injury="yes" if anyone is hurt, bleeding, unconscious or needs an ambulance; "no" ONLY if caller explicitly says nobody is hurt (e.g. "koi ghayal nahi", "nobody hurt"); else "unknown" (and omit injuries from updates).
confirmed=true ONLY when phase is "confirm" and caller clearly confirms the read-back (haan, sahi hai, yes, correct) without modifying any field.
resume=true only if caller says help/112 is handled and wants to continue.
lang = language the caller spoke.`;

function speakSys(lang) {
  return `You are ClaimSathi, a calm, brief voice assistant helping a policyholder file a motor insurance claim at the roadside. Reply in the caller's language (code "${lang}"); Hindi in Devanagari, keep vehicle/policy IDs and place names in Latin letters. Plain spoken text: no markdown, no emoji, no lists. Never promise approval, payout amount or who is at fault; if asked, say the insurer will review. Keep it under 35 words unless reading back. Follow the ACTION exactly.`;
}

function actionPrompt(action, claim, claimId) {
  const c = JSON.stringify({ ...claim, emergency_ack: undefined });
  switch (action.type) {
    case 'emergency': return `ACTION: someone is hurt. In one or two short sentences: tell them to call 112 right now before anything else, and that the claim is paused until help is arranged. Nothing else.`;
    case 'invalid': return `ACTION: the ${action.field.replace('_', ' ')} you heard did not look valid. Politely ask them to repeat it slowly, ${action.field === 'vehicle_number' ? 'letter by letter, like KA 05 MX 4321' : 'character by character'}.`;
    case 'ask': return `ACTION: acknowledge what was captured in at most 5 words (or nothing), then ask ONE short question for: ${FIELD_HELP[action.field]}. Known so far: ${c}`;
    case 'readback': return `ACTION: read the whole claim back in short sentences, saying each value exactly as stored (policy, vehicle, date and time, place, damaged parts, other party, injuries), then ask "Is everything correct?" and mention they can say what to change. Claim: ${c}`;
    case 'done': return `ACTION: the caller confirmed. Thank them briefly, say the claim reference is ${claimId} (say it as given), and that the insurer will review and contact them. No promises on approval, amount or fault. Claim: ${c}`;
    default: return 'ACTION: say you did not catch that and ask them to repeat.';
  }
}

const FALLBACK = {
  en: {
    emergency: 'Please call 112 right now. Your claim is paused until help is arranged.',
    invalid: 'I could not catch that number. Please say it again slowly, letter by letter.',
    ask: (f) => `Please tell me ${FIELD_HELP[f]}.`,
    readback: (c) => `Policy ${c.policy_number}, vehicle ${c.vehicle_number}, at ${c.incident_time}, ${c.location}. Damage: ${(c.damaged_parts || []).join(', ')}. Other party: ${c.third_party}. Injuries: ${c.injuries}. Is everything correct?`,
    done: (c, id) => `Thank you. Your claim reference is ${id}. The insurer will contact you.`,
  },
  hi: {
    emergency: 'कृपया अभी 112 पर कॉल करें। मदद मिलने तक आपका क्लेम रुका हुआ है।',
    invalid: 'मैं वह नंबर समझ नहीं पाया। कृपया धीरे-धीरे, एक-एक अक्षर बोलकर दोबारा बताइए।',
    ask: (f) => `कृपया बताइए: ${FIELD_HELP[f]}।`,
    readback: (c) => `पॉलिसी ${c.policy_number}, गाड़ी ${c.vehicle_number}, समय ${c.incident_time}, जगह ${c.location}। क्या सब सही है?`,
    done: (c, id) => `धन्यवाद। आपका क्लेम रेफरेंस ${id} है। बीमा कंपनी आपसे संपर्क करेगी।`,
  },
};
function fallbackReply(lang, action, claim, id) {
  const t = FALLBACK[lang] || FALLBACK.en;
  const v = t[action.type];
  return typeof v === 'function' ? v(action.field || claim, id) : v || FALLBACK.en.invalid;
}

function sanitizeClaim(claim) {
  const out = {};
  for (const k of [...L.REQUIRED, 'incident_date', 'emergency_ack']) if (claim && claim[k] !== undefined) out[k] = claim[k];
  return out;
}

async function handleTurn(b) {
  const transcript = String(b.transcript || '').slice(0, 1500).trim();
  if (!transcript) throw Object.assign(new Error('Empty transcript'), { status: 400 });
  let claim = sanitizeClaim(b.claim);
  const prevPhase = b.phase || 'collect';
  const now = new Date().toLocaleString('en-IN', { timeZone: TZ, dateStyle: 'full', timeStyle: 'short' });
  const todayISO = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

  const user = JSON.stringify({ now, phase: prevPhase, claim, transcript, digit_hint: L.collapseSpoken(transcript) });
  let ex = { updates: {}, injury: 'unknown', confirmed: false, resume: false, lang: b.lang || 'en' };
  try {
    ex = { ...ex, ...L.parseJson(await evon([{ role: 'system', content: EXTRACT_SYS }, ...((b.history || []).slice(-4).map((h) => ({ role: h.role === 'agent' ? 'assistant' : 'user', content: String(h.text).slice(0, 400) }))), { role: 'user', content: user }], { json: true, max: 450 })) };
  } catch (e) {
    if (!/json/.test(e.message)) throw e; // network/API errors surface; only parse failures degrade
  }

  // merge updates
  let changed = false, invalid = null;
  const u = ex.updates && typeof ex.updates === 'object' ? ex.updates : {};
  for (const [k, v] of Object.entries(u)) {
    if (![...L.REQUIRED, 'incident_date'].includes(k) || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    let val = v;
    if (k === 'vehicle_number') { const n = L.normVehicle(v); if (!n.valid) { invalid = k; continue; } val = n.value; }
    if (k === 'policy_number') { const n = L.normPolicy(v); if (!n.valid) { invalid = k; continue; } val = n.value; }
    if (k === 'injuries') val = String(v).toLowerCase().startsWith('y') ? 'yes' : 'no';
    if (JSON.stringify(claim[k]) !== JSON.stringify(val)) { claim[k] = val; changed = true; }
  }
  if (claim.incident_time && !claim.incident_date) claim.incident_date = todayISO;

  // injury safety: any signal of injury wins over "no"
  const hurt = L.injuryHint(transcript) || ex.injury === 'yes' || claim.injuries === 'yes';
  if (hurt) claim.injuries = 'yes';
  else if (ex.injury === 'no' && !claim.injuries) claim.injuries = 'no';
  if (b.resume || ex.resume) claim.emergency_ack = true;

  const lang = ex.lang || 'en';
  const missing = L.missingFields(claim);
  let action, phase, claimId = b.claimId || null;
  if (claim.injuries === 'yes' && !claim.emergency_ack) { action = { type: 'emergency' }; phase = 'paused'; }
  else if (invalid) { action = { type: 'invalid', field: invalid }; phase = 'collect'; }
  else if (missing.length) { action = { type: 'ask', field: missing[0] }; phase = 'collect'; }
  else if (prevPhase === 'confirm' && ex.confirmed && !changed) {
    claimId = 'CLM-' + todayISO.replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
    action = { type: 'done' }; phase = 'done';
    try {
      const dataDir = path.join(__dirname, 'data');
      fs.mkdirSync(dataDir, { recursive: true });
      fs.appendFileSync(path.join(dataDir, 'claims.jsonl'), JSON.stringify({ claimId, at: new Date().toISOString(), claim }) + '\n');
    } catch { /* read-only fs */ }
  } else { action = { type: 'readback' }; phase = 'confirm'; }

  let reply;
  try {
    reply = (await evon([{ role: 'system', content: speakSys(lang) }, { role: 'user', content: actionPrompt(action, claim, claimId) }], { max: 260 })).trim();
  } catch { reply = ''; }
  if (!reply || (action.type === 'emergency' && !/112/.test(reply))) reply = fallbackReply(lang, action, claim, claimId);
  reply = L.guardReply(reply.replace(/[*_#`]/g, ''));

  return { reply, speech: L.speechify(reply, claim), claim, phase, missing, claimId, lang, action: action.type };
}

// ---- Gnani diagnostic test ----
async function testGnaniConnection(voice) {
  const t0 = Date.now();
  const out = { ok: false, latencyMs: 0, baseUrl: BASE, evon: { ok: false }, timbre: { ok: false } };
  try {
    const text = await evon([{ role: 'user', content: 'Reply with OK only.' }], { max: 12 });
    out.evon = { ok: true, sample: text.slice(0, 60) };
  } catch (e) {
    out.evon = { ok: false, status: e.status || 500, error: e.message };
  }
  try {
    const wav = await timbre('ClaimSathi ready.', { voice });
    out.timbre = { ok: wav.length > 44, bytes: wav.length, voice: L.TIMBRE_VOICES.includes(voice) ? voice : VOICE };
  } catch (e) {
    out.timbre = { ok: false, status: e.status || 500, error: e.message };
  }
  out.latencyMs = Date.now() - t0;
  out.ok = out.evon.ok;
  return out;
}

// ---- http plumbing ----
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function readBody(req, limit) {
  return new Promise((res, rej) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > limit) { rej(Object.assign(new Error('Payload too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => res(Buffer.concat(chunks)));
    req.on('error', rej);
  });
}
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return send(res, 200, {
        ok: true,
        hasKey: !!KEY,
        models: { stt: 'prisma-v3.0', llm: 'evon-v3.5', tts: 'timbre-v3.0' },
        voice: VOICE,
        voices: L.TIMBRE_VOICES,
        sttContext: STT_CONTEXT,
        baseUrl: BASE,
        isLocalhost: isLocalClient(req),
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/gnani/config') {
      if (!isLocalClient(req)) return send(res, 403, { error: 'Localhost only. Set GNANI_API_KEY in your deployment environment.' });
      const b = JSON.parse((await readBody(req, 16 * 1024)).toString() || '{}');
      const updates = {};
      if (typeof b.apiKey === 'string' && b.apiKey.trim()) {
        if (KEY && !b.overwrite) return send(res, 409, { error: 'API key is already set in .env.' });
        KEY = b.apiKey.trim();
        updates.GNANI_API_KEY = KEY;
      }
      if (typeof b.voice === 'string' && L.TIMBRE_VOICES.includes(b.voice)) {
        VOICE = b.voice;
        updates.TTS_VOICE = VOICE;
      }
      if (typeof b.sttContext === 'boolean') {
        STT_CONTEXT = b.sttContext;
        updates.STT_CONTEXT = STT_CONTEXT ? 'on' : 'off';
      }
      if (Object.keys(updates).length) writeEnvValues(updates);
      return send(res, 200, { ok: true, hasKey: !!KEY, voice: VOICE, sttContext: STT_CONTEXT });
    }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      if (!KEY) return send(res, 503, { error: 'GNANI_API_KEY is not set on the server (see README).' });
      if (!allowed(ip)) return send(res, 429, { error: 'Daily demo limit reached. Please try again tomorrow.' });
      if (url.pathname === '/api/gnani/test') {
        const b = JSON.parse((await readBody(req, 4 * 1024)).toString() || '{}');
        return send(res, 200, await testGnaniConnection(b.voice || VOICE));
      }
      if (url.pathname === '/api/stt') {
        const wav = await readBody(req, 3 * 1024 * 1024);
        if (wav.length < 2000) return send(res, 400, { error: 'Audio too short.' });
        const ctxParam = url.searchParams.get('context');
        const sttContext = ctxParam === 'off' ? false : ctxParam === 'on' ? true : STT_CONTEXT;
        return send(res, 200, await prisma(wav, { sttContext }));
      }
      if (url.pathname === '/api/turn') return send(res, 200, await handleTurn(JSON.parse((await readBody(req, 64 * 1024)).toString() || '{}')));
      if (url.pathname === '/api/tts') {
        const { text, voice } = JSON.parse((await readBody(req, 16 * 1024)).toString() || '{}');
        if (!text || text.length > 900) return send(res, 400, { error: 'Bad text.' });
        const audio = await timbre(text, { voice });
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
        return res.end(audio);
      }
      return send(res, 404, { error: 'Not found' });
    }
    // static
    const routePath = url.pathname === '/' ? '/index.html' : url.pathname === '/app' ? '/app.html' : url.pathname;
    let p = path.normalize(decodeURIComponent(routePath));
    const file = path.join(__dirname, 'public', p);
    if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  } catch (e) {
    console.error(req.url, e.message);
    send(res, e.status && e.status >= 400 && e.status < 600 ? e.status : 500, { error: e.message || 'Server error' });
  }
});

// ---- Realtime Prisma WebSocket relay (/api/stt/stream -> wss://api.vachana.ai/stt/v3/stream) ----
server.on('upgrade', async (req, sock) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/api/stt/stream') { sock.destroy(); return; }
  if (!KEY) { sock.write('HTTP/1.1 503 Service Unavailable\r\n\r\n'); sock.destroy(); return; }
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
  if (!allowed(ip)) { sock.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); sock.destroy(); return; }

  const ctxParam = url.searchParams.get('context');
  const sttContext = ctxParam === 'off' ? false : ctxParam === 'on' ? true : STT_CONTEXT;
  const upstreamUrl = BASE.replace(/^http/, 'ws') + '/stt/v3/stream';
  const upstreamHeaders = {
    'X-API-Key-ID': KEY,
    model: 'prisma-v3.0',
    language_code: 'indic-auto',
    format: 'transcribe',
  };
  if (sttContext) {
    upstreamHeaders.keyterms = JSON.stringify(KEYTERMS);
    upstreamHeaders.topic = TOPIC;
  }

  let upstream = null;
  const browser = WS.acceptUpgrade(req, sock, {
    onMessage: (opcode, payload) => {
      if (!upstream) return;
      if (opcode === 0x2) upstream.sendBinary(payload);
      else if (opcode === 0x1) upstream.sendText(payload.toString('utf8'));
    },
    onClose: () => { if (upstream) upstream.close(); },
  });
  if (!browser) return;

  try {
    upstream = await WS.connectClient(upstreamUrl, upstreamHeaders, {
      onMessage: (opcode, payload) => {
        if (opcode === 0x1) browser.sendText(payload.toString('utf8'));
      },
      onClose: () => browser.close(),
    });
    browser.sendText(JSON.stringify({ event: 'relay_connected' }));
  } catch (e) {
    browser.sendText(JSON.stringify({ event: 'error', message: e.message }));
    browser.close();
  }
});

server.listen(PORT, () => console.log(`ClaimSathi on http://localhost:${PORT}  (Gnani key: ${KEY ? 'set' : 'MISSING'})`));
