// End-to-end claim flow against a MOCK Gnani backend (real API needs a key + network).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');

const SCRIPT = {
  'hurt': { updates: {}, injury: 'yes', confirmed: false, lang: 'en' },
  'all': { updates: { injuries: 'no', policy_number: 'pol 22917734', vehicle_number: 'ka5mx4321', incident_time: '21:40', location: 'MG Road signal', damaged_parts: ['mudguard'], third_party: 'none' }, injury: 'no', confirmed: false, lang: 'en' },
  'badveh': { updates: { vehicle_number: 'KA 05' }, injury: 'unknown', confirmed: false, lang: 'en' },
  'yes': { updates: {}, injury: 'unknown', confirmed: true, lang: 'en' },
  'fix': { updates: { vehicle_number: 'KA 05 MK 4321' }, injury: 'unknown', confirmed: false, lang: 'en' },
};

const mock = http.createServer((req, res) => {
  if (req.url === '/api/v1/tts/inference') {
    res.writeHead(200, { 'Content-Type': 'audio/wav' });
    res.end(Buffer.alloc(128, 1));
    return;
  }
  let b = '';
  req.on('data', (c) => (b += c));
  req.on('end', () => {
    const j = JSON.parse(b || '{}');
    const sys = j.messages[0].content;
    let content;
    if (/extract/i.test(sys)) {
      const u = JSON.parse(j.messages.at(-1).content);
      content = JSON.stringify(SCRIPT[u.transcript] || SCRIPT.yes);
    } else if (/Reply with OK/i.test(sys)) {
      content = 'OK';
    } else {
      content = /someone is hurt/.test(j.messages[1].content)
        ? 'Please be careful.'
        : 'Okay. Reading back: all good. Your claim will be approved. Is everything correct?';
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
});

let srv;
const get = (p) => fetch('http://localhost:4101' + p).then((r) => r.json());
const post = (p, o) => fetch('http://localhost:4101' + p, { method: 'POST', body: JSON.stringify(o) }).then((r) => r.json());

test.before(async () => {
  await new Promise((r) => mock.listen(4100, '127.0.0.1', r));
  srv = spawn('node', ['server.js'], {
    cwd: __dirname + '/..',
    env: { ...process.env, PORT: '4101', GNANI_API_KEY: 'x', GNANI_BASE_URL: 'http://127.0.0.1:4100' },
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server failed to start in time')), 5000);
    srv.stdout.on('data', (d) => {
      if (String(d).includes('ClaimSathi on')) { clearTimeout(timer); resolve(); }
    });
    srv.stderr.on('data', (d) => console.error(String(d)));
  });
});

test.after(() => { srv.kill(); mock.close(); });

test('health & live Gnani diagnostic test endpoint work', async () => {
  const h = await get('/api/health');
  assert.equal(h.ok, true);
  assert.equal(h.hasKey, true);
  assert.ok(Array.isArray(h.voices) && h.voices.includes('Shivani'));
  const t = await post('/api/gnani/test', { voice: 'Shivani' });
  assert.equal(t.ok, true);
  assert.equal(t.evon.ok, true);
  assert.equal(t.timbre.ok, true);
});

test('injury pauses the claim and forces a 112 message', async () => {
  const r = await post('/api/turn', { transcript: 'hurt', claim: {}, phase: 'collect' });
  assert.equal(r.phase, 'paused');
  assert.equal(r.claim.injuries, 'yes');
  assert.match(r.reply, /112/);
});

test('regex safety net catches injury even if the LLM says unknown', async () => {
  const r = await post('/api/turn', { transcript: 'bike wale ko chot lagi hai', claim: {}, phase: 'collect' });
  assert.equal(r.phase, 'paused');
});

test('full claim -> normalised IDs -> readback; promise stripped; IDs spelled for TTS', async () => {
  const r = await post('/api/turn', { transcript: 'all', claim: {}, phase: 'collect' });
  assert.equal(r.phase, 'confirm');
  assert.equal(r.claim.vehicle_number, 'KA 05 MX 4321');
  assert.equal(r.claim.policy_number, 'POL22917734');
  assert.doesNotMatch(r.reply, /will be approved/);
  globalThis.confirmClaim = r.claim;
});

test('correction during confirm re-reads back instead of finishing', async () => {
  const r = await post('/api/turn', { transcript: 'fix', claim: globalThis.confirmClaim, phase: 'confirm' });
  assert.equal(r.phase, 'confirm');
  assert.equal(r.claim.vehicle_number, 'KA 05 MK 4321');
  globalThis.confirmClaim = r.claim;
});

test('invalid vehicle number is rejected and re-asked', async () => {
  const r = await post('/api/turn', { transcript: 'badveh', claim: {}, phase: 'collect' });
  assert.equal(r.action, 'invalid');
  assert.equal(r.claim.vehicle_number, undefined);
});

test('confirmation finalises with a claim reference', async () => {
  const r = await post('/api/turn', { transcript: 'yes', claim: globalThis.confirmClaim, phase: 'confirm' });
  assert.equal(r.phase, 'done');
  assert.match(r.claimId, /^CLM-\d{8}-[A-Z0-9]{4}$/);
});
