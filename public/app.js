'use strict';
const $ = (s) => document.querySelector(s);

const ICONS = {
  injuries: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  policy_number: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  vehicle_number: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 12h10"/></svg>',
  incident_time: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  location: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg>',
  damaged_parts: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.8 3.8z"/></svg>',
  third_party: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
};

const FIELDS = [
  ['injuries', 'Anyone hurt', ICONS.injuries],
  ['policy_number', 'Policy number', ICONS.policy_number],
  ['vehicle_number', 'Vehicle number', ICONS.vehicle_number],
  ['incident_time', 'When', ICONS.incident_time],
  ['location', 'Where', ICONS.location],
  ['damaged_parts', 'Damaged parts', ICONS.damaged_parts],
  ['third_party', 'Third party', ICONS.third_party],
];

const SAMPLES = [
  { label: '1. Accident + time', text: 'signal pe peeche se car ne maara, bike ka mudguard toot gaya, around 9:40' },
  { label: '2. Policy ID', text: 'Policy number P O L two two nine one seven seven' },
  { label: '3. Vehicle No.', text: 'meri gaadi KA zero five M X four three two one hai' },
  { label: '4. No hurt + 3rd party', text: 'koi ghayal nahi hai, car ka number MH 12 AB 1234 tha' },
  { label: '5. Fix MX → MK', text: 'nahi, MX nahi, MK' },
  { label: '6. Confirm Yes', text: 'haan, sab sahi hai' },
  { label: 'Injury / 112', text: 'ek aadmi ko chot lagi hai, khoon aa raha hai', danger: true },
];

const STATE_CODES = {
  AN: 'Andaman & Nicobar', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam',
  BR: 'Bihar', CG: 'Chhattisgarh', CH: 'Chandigarh', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat',
  HP: 'Himachal Pradesh', HR: 'Haryana', JH: 'Jharkhand', JK: 'Jammu & Kashmir',
  KA: 'Karnataka', KL: 'Kerala', LA: 'Ladakh', MH: 'Maharashtra', MP: 'Madhya Pradesh',
  OD: 'Odisha', PB: 'Punjab', RJ: 'Rajasthan', TN: 'Tamil Nadu', TS: 'Telangana',
  UK: 'Uttarakhand', UP: 'Uttar Pradesh', WB: 'West Bengal',
};

let S = fresh();
let CFG = {
  hasKey: false,
  isLocalhost: false,
  voice: 'Shivani',
  voices: ['Shivani', 'Avinash', 'Lakshmi', 'Kalpana', 'Shubham', 'Prakash', 'Devansh', 'Yashraj', 'Chetana', 'Vasudha', 'Riyaa', 'Tarika', 'Harshad'],
  sttContext: true,
  sttMode: 'rest', // 'rest' | 'ws'
  tapMode: false,
  mockMode: false,
};

function fresh() {
  return { claim: {}, phase: 'collect', history: [], claimId: null, busy: false, lang: 'en' };
}

// ---------- UI helpers ----------
const status = (s, t) => { $('#pill').dataset.s = s; $('#pill em').textContent = t; };
function toast(t) {
  const e = $('#toast');
  e.textContent = t;
  e.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (e.hidden = true), 5000);
}

function bubble(who, text, opts = {}) {
  const d = document.createElement('div');
  d.className = 'msg ' + who + (opts.card ? ' ' + opts.card : '');
  if (who !== 'sys') {
    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const whoLbl = document.createElement('small');
    whoLbl.textContent = who === 'me' ? 'Caller' : 'ClaimSathi';
    meta.append(whoLbl);

    const rightWrap = document.createElement('div');
    rightWrap.style.cssText = 'display:flex;align-items:center;gap:6px;';
    if (opts.lang) {
      const lc = document.createElement('span');
      lc.className = 'lang-chip';
      lc.textContent = opts.lang.toUpperCase();
      rightWrap.append(lc);
    }
    if (who === 'agent' && opts.speech) {
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.className = 'replay-btn';
      rb.textContent = 'Replay';
      rb.onclick = () => speak(opts.speech);
      rightWrap.append(rb);
    }
    meta.append(rightWrap);
    d.append(meta);
  }
  const body = document.createElement('div');
  body.textContent = text;
  d.append(body);
  $('#chat').append(d);
  d.scrollIntoView({ block: 'end' });
  return d;
}

function typing() {
  const d = document.createElement('div');
  d.className = 'msg agent';
  d.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
  $('#chat').append(d);
  d.scrollIntoView({ block: 'end' });
  return d;
}

function fmtTime(c) {
  if (!c.incident_time) return null;
  const [h, m] = c.incident_time.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const t = `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${ap}`;
  const d = c.incident_date ? new Date(c.incident_date + 'T00:00') : null;
  return (d && !isNaN(d) ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + ' · ' : '') + t;
}

const show = {
  injuries: (c) => (c.injuries === 'yes' ? 'Yes · Call 112 first' : c.injuries === 'no' ? 'No one hurt' : null),
  policy_number: (c) => c.policy_number || null,
  vehicle_number: (c) => c.vehicle_number || null,
  incident_time: fmtTime,
  location: (c) => c.location || null,
  damaged_parts: (c) => (c.damaged_parts && c.damaged_parts.length ? c.damaged_parts : null),
  third_party: (c) => c.third_party || null,
};

function plateStateLabel(plate) {
  if (!plate) return null;
  if (/^\d{2}\s+BH\b/.test(plate)) return 'Bharat Series';
  const code = plate.slice(0, 2).toUpperCase();
  return STATE_CODES[code] || null;
}

let prev = {};
function renderClaim() {
  const c = S.claim;
  let n = 0;

  $('#fields').innerHTML = FIELDS.map(([k, label, ico]) => {
    const v = show[k](c);
    const has = v !== null && (!Array.isArray(v) || v.length > 0);
    if (has) n++;
    const bad = k === 'injuries' && c.injuries === 'yes';
    const pop = has && JSON.stringify(prev[k]) !== JSON.stringify(c[k]) ? ' pop' : '';
    return `<li class="${has ? (bad ? 'bad' : 'ok') : ''}${pop}">
      <span class="ico" aria-hidden="true">${ico}</span>
      <div><div class="k">${label}</div><div class="v ${k === 'policy_number' || k === 'vehicle_number' ? 'mono' : ''} ${has ? '' : 'empty'}"></div></div>
      <span class="d">${has ? (bad ? '!' : '✓') : ''}</span>
    </li>`;
  }).join('');

  [...$('#fields').children].forEach((li, i) => {
    const key = FIELDS[i][0];
    const v = show[key](c);
    const valEl = li.querySelector('.v');
    if (Array.isArray(v)) {
      valEl.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'dmg-tags';
      v.forEach((part) => {
        const s = document.createElement('span');
        s.className = 'dmg-tag';
        s.textContent = part;
        wrap.append(s);
      });
      valEl.append(wrap);
    } else {
      valEl.textContent = v || 'Pending…';
    }
  });

  // Number plate + state tag
  const pl = $('#plate');
  $('#plateNum').textContent = c.vehicle_number || 'KA 00 XX 0000';
  pl.classList.toggle('set', !!c.vehicle_number);
  if (c.vehicle_number && prev.vehicle_number !== c.vehicle_number) {
    pl.classList.remove('flash');
    void pl.offsetWidth;
    pl.classList.add('flash');
  }
  const st = plateStateLabel(c.vehicle_number);
  $('#stateTag').hidden = !st;
  if (st) $('#stateTag').textContent = st;

  // Progress segments
  $('#progTxt').textContent = `${n} / 7 fields captured`;
  $('#progPct').textContent = `${Math.round((n / 7) * 100)}%`;
  [...$('#segs').children].forEach((seg, idx) => {
    seg.classList.toggle('on', idx < n && !(idx === 0 && c.injuries === 'yes'));
    seg.classList.toggle('bad', idx === 0 && c.injuries === 'yes');
  });

  // Reference stamp + Stepper
  const ref = $('#ref');
  ref.textContent = S.claimId || (S.phase === 'confirm' ? 'CONFIRM?' : S.phase === 'paused' ? 'PAUSED' : 'DRAFT');
  ref.className = 'ref' + (S.claimId ? ' done' : S.phase === 'paused' ? ' paused' : S.phase === 'confirm' ? ' confirm' : '');

  const phaseOrder = { collect: 0, paused: 0, confirm: 1, done: 2 };
  const idx = phaseOrder[S.phase] ?? 0;
  [...$('#stepper').querySelectorAll('.step')].forEach((el, i) => {
    el.classList.toggle('active', i === idx && S.phase !== 'done');
    el.classList.toggle('done', i < idx || S.phase === 'done');
  });

  $('#copyBtn').disabled = !S.claimId;
  $('#dlBtn').disabled = !S.claimId;
  $('#emergency').hidden = S.phase !== 'paused';
  if (S.phase === 'paused' && c.location) {
    $('#emLoc').hidden = false;
    $('#emLoc').textContent = c.location;
  } else {
    $('#emLoc').hidden = true;
  }

  prev = JSON.parse(JSON.stringify(c));
}

// ---------- Waveform visualizer ----------
let waveLevel = 0;
let waveMode = 'idle'; // 'idle' | 'rec' | 'speak'
function drawWave() {
  const cv = $('#wave');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  ctx.clearRect(0, 0, w, h);
  const bars = 44;
  const gap = w / bars;
  const t = performance.now() / 120;
  for (let i = 0; i < bars; i++) {
    let amp = 0.08;
    if (waveMode === 'rec') {
      const env = Math.sin((i / (bars - 1)) * Math.PI);
      amp = Math.max(0.1, Math.min(1, waveLevel * 1.45 * env * (0.55 + 0.45 * Math.sin(t * 1.9 + i * 0.7))));
    } else if (waveMode === 'speak') {
      const env = Math.sin((i / (bars - 1)) * Math.PI);
      amp = Math.max(0.12, env * (0.35 + 0.45 * Math.abs(Math.sin(t + i * 0.55))));
    }
    const bh = Math.max(3, amp * (h - 8));
    ctx.fillStyle = waveMode === 'rec' ? '#ff5c5e' : waveMode === 'speak' ? '#2fe09a' : '#2a364e';
    const x = i * gap + 2;
    const y = (h - bh) / 2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, Math.max(3, gap - 4), bh, 3);
    else ctx.rect(x, y, Math.max(3, gap - 4), bh);
    ctx.fill();
  }
  requestAnimationFrame(drawWave);
}
requestAnimationFrame(drawWave);

// ---------- Offline UI Preview Simulator ----------
function mockTurn(transcript, extra = {}) {
  const t = transcript.trim();
  const c = { ...S.claim };
  const lower = t.toLowerCase();
  const hurt = /(hurt|injur|bleed|chot|ghayal|khoon|घायल|चोट)/i.test(t) && !/(no\b|nobody|nahi|nahin|नहीं)/i.test(t);

  if (extra.resume || /help is arranged/i.test(t)) c.emergency_ack = true;
  if (/koi ghayal nahi|nobody is hurt|no one hurt/i.test(t)) c.injuries = 'no';
  if (/9:40|9\.40/.test(t)) { c.incident_time = '09:40'; c.incident_date = new Date().toISOString().slice(0, 10); }
  if (/signal/i.test(t) && !c.location) c.location = 'MG Road Traffic Signal';
  if (/mudguard/i.test(t)) c.damaged_parts = ['mudguard'];
  if (/car ne maara|mh\s*12\s*ab\s*1234/i.test(t)) {
    c.third_party = /mh\s*12\s*ab\s*1234/i.test(t) ? 'Car (MH 12 AB 1234)' : 'Rear-ended by car';
  }
  if (/pol/i.test(t)) c.policy_number = 'POL229177';
  if (/ka.*05.*m\s*x.*4321|ka zero five m x four three two one/i.test(lower)) c.vehicle_number = 'KA 05 MX 4321';
  if (/mk\b/i.test(t) && c.vehicle_number) c.vehicle_number = 'KA 05 MK 4321';
  if (hurt) c.injuries = 'yes';

  const req = ['injuries', 'policy_number', 'vehicle_number', 'incident_time', 'location', 'damaged_parts', 'third_party'];
  const missing = req.filter((k) => !c[k] || (Array.isArray(c[k]) && !c[k].length));

  let phase = 'collect', reply = '', claimId = S.claimId;
  if (c.injuries === 'yes' && !c.emergency_ack) {
    phase = 'paused';
    reply = 'Please call 112 right now before anything else. Your claim is paused until help is arranged.';
  } else if (missing.length) {
    const prompts = {
      injuries: 'First, is anyone hurt or injured?',
      policy_number: 'Please say your policy number, letter by letter and digit by digit.',
      vehicle_number: 'What is your vehicle registration number, like KA 05 MX 4321?',
      incident_time: 'What time did the accident happen?',
      location: 'Where did it happen? Tell me the road or landmark.',
      damaged_parts: 'Which parts of your vehicle are damaged?',
      third_party: 'Was another vehicle or person involved?',
    };
    reply = 'Got it. ' + prompts[missing[0]];
  } else if (S.phase === 'confirm' && /\b(yes|haan|ha|correct|sahi|ok)\b/i.test(lower) && !/mk\b/i.test(lower)) {
    phase = 'done';
    claimId = 'CLM-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-DEMO';
    reply = `Thank you. Your claim reference is ${claimId}. The insurer will review your claim and contact you.`;
  } else {
    phase = 'confirm';
    reply = `Let me read that back: Policy ${c.policy_number}, vehicle ${c.vehicle_number}, at ${c.incident_time}, ${c.location}. Damage: ${(c.damaged_parts || []).join(', ')}. Other party: ${c.third_party}. Injuries: ${c.injuries}. Is everything correct?`;
  }
  return { reply, speech: reply, claim: c, phase, missing, claimId, lang: 'en', action: phase };
}

// ---------- API ----------
async function api(path, body, raw) {
  const r = await fetch(path, {
    method: 'POST',
    headers: raw ? { 'Content-Type': 'audio/wav' } : { 'Content-Type': 'application/json' },
    body: raw ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    let m = 'Request failed';
    try { m = (await r.json()).error || m; } catch { /* ignore */ }
    throw new Error(m);
  }
  return r;
}

// ---------- Conversation turn ----------
async function turn(transcript, extra = {}) {
  S.busy = true;
  $('#mic').disabled = true;
  status('working', CFG.mockMode ? 'Simulating…' : 'Evon LLM…');
  bubble('me', transcript);
  S.history.push({ role: 'user', text: transcript });
  const t = typing();

  try {
    let r;
    if (CFG.mockMode) {
      await new Promise((res) => setTimeout(res, 420));
      r = mockTurn(transcript, extra);
    } else {
      r = await (await api('/api/turn', {
        transcript, claim: S.claim, phase: S.phase, history: S.history,
        claimId: S.claimId, lang: S.lang, ...extra,
      })).json();
    }
    t.remove();
    S.claim = r.claim;
    S.phase = r.phase;
    S.claimId = r.claimId;
    S.lang = r.lang || S.lang;

    const card = r.phase === 'confirm' ? 'confirm-card' : r.phase === 'done' ? 'done-card' : '';
    bubble('agent', r.reply, { lang: r.lang, speech: CFG.hasKey && !CFG.mockMode ? r.speech : null, card });
    S.history.push({ role: 'agent', text: r.reply });
    renderClaim();

    if (r.phase === 'paused') status('paused', 'Call 112');
    else if (r.phase === 'done') status('done', 'Claim Filed');
    else status('idle', 'Ready');

    if (CFG.hasKey && !CFG.mockMode) await speak(r.speech);
  } catch (e) {
    t.remove();
    toast(e.message);
    status('idle', 'Ready');
  } finally {
    S.busy = false;
    $('#mic').disabled = false;
    if ($('#pill').dataset.s === 'speaking') status(S.phase === 'done' ? 'done' : 'idle', S.phase === 'done' ? 'Claim Filed' : 'Ready');
  }
}

let player = null;
async function speak(text) {
  stopSpeaking();
  try {
    status('speaking', `Timbre (${CFG.voice})…`);
    waveMode = 'speak';
    const blob = await (await api('/api/tts', { text, voice: CFG.voice })).blob();
    player = new Audio(URL.createObjectURL(blob));
    await new Promise((res) => { player.onended = player.onerror = res; player.play().catch(res); });
  } catch (e) {
    toast('Voice unavailable: ' + e.message);
  }
  waveMode = 'idle';
  status(S.phase === 'paused' ? 'paused' : S.phase === 'done' ? 'done' : 'idle',
    S.phase === 'paused' ? 'Call 112' : S.phase === 'done' ? 'Claim Filed' : 'Ready');
}
function stopSpeaking() {
  if (player) { player.pause(); player = null; }
  if (waveMode === 'speak') waveMode = 'idle';
}

// ---------- Recording: PCM -> 16 kHz mono WAV + optional Realtime WS Stream ----------
let rec = null;

function downsampleToInt16(floatArr, rate) {
  const ratio = rate / 16000;
  const n = Math.floor(floatArr.length / ratio);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(floatArr.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += floatArr[j];
    const v = Math.max(-1, Math.min(1, s / Math.max(1, b - a)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return pcm;
}

function toWav(chunks, rate) {
  let len = 0;
  chunks.forEach((c) => (len += c.length));
  const all = new Float32Array(len);
  let o = 0;
  chunks.forEach((c) => { all.set(c, o); o += c.length; });
  const pcm = downsampleToInt16(all, rate);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const dv = new DataView(buf);
  const w = (p, s) => [...s].forEach((c, i) => dv.setUint8(p + i, c.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVEfmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  new Int16Array(buf, 44).set(pcm);
  return buf;
}

async function startRec() {
  if (S.busy || rec) return;
  if (CFG.mockMode && !CFG.hasKey) {
    toast('Offline Preview Mode has no live STT. Use the quick chips or text box, or connect a Gnani key.');
    return;
  }
  stopSpeaking();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true, autoGainControl: true },
    });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];

    let ws = null;
    let wsTranscript = '';
    if (CFG.sttMode === 'ws' && CFG.hasKey) {
      try {
        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${location.host}/api/stt/stream?context=${CFG.sttContext ? 'on' : 'off'}`);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            const txt = msg.transcript || msg.text || msg.data?.transcript || '';
            if (txt) wsTranscript = txt.trim();
          } catch { /* ignore */ }
        };
      } catch { ws = null; }
    }

    proc.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0));
      chunks.push(d);
      let s = 0;
      for (let i = 0; i < d.length; i += 8) s += d[i] * d[i];
      waveLevel = Math.min(1, Math.sqrt(s / (d.length / 8)) * 6);
      $('#mic').style.setProperty('--lvl', waveLevel.toFixed(2));
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(downsampleToInt16(d, ctx.sampleRate).buffer);
      }
    };

    src.connect(proc);
    proc.connect(ctx.destination);
    rec = {
      stream, ctx, src, proc, chunks, ws,
      getWsTranscript: () => wsTranscript,
      t0: performance.now(),
      timer: setTimeout(stopRec, 28000),
    };
    waveMode = 'rec';
    $('#mic').classList.add('rec');
    status('listening', CFG.sttMode === 'ws' ? 'Streaming…' : 'Listening…');
    $('#hint').textContent = CFG.tapMode ? 'Tap to stop' : 'Release to send';
  } catch {
    toast('Microphone blocked. Allow mic access, or use the text box.');
  }
}

async function stopRec() {
  if (!rec) return;
  const r = rec;
  rec = null;
  clearTimeout(r.timer);
  r.proc.disconnect();
  r.src.disconnect();
  r.stream.getTracks().forEach((t) => t.stop());
  const rate = r.ctx.sampleRate;
  r.ctx.close();
  waveMode = 'idle';
  waveLevel = 0;
  $('#mic').classList.remove('rec');
  $('#mic').style.setProperty('--lvl', 0);
  $('#hint').textContent = CFG.tapMode ? 'Tap to talk' : 'Hold or Space';

  if (performance.now() - r.t0 < 450) {
    if (r.ws) try { r.ws.close(); } catch { /* */ }
    status('idle', 'Ready');
    return toast(CFG.tapMode ? 'Speak for at least half a second before stopping.' : 'Hold the button while you speak.');
  }

  S.busy = true;
  $('#mic').disabled = true;
  status('working', 'Prisma STT…');

  try {
    let transcript = '';
    if (r.ws) {
      await new Promise((res) => setTimeout(res, 350));
      transcript = r.getWsTranscript();
      try { r.ws.close(); } catch { /* */ }
    }
    if (!transcript) {
      const wav = toWav(r.chunks, rate);
      const j = await (await api(`/api/stt?context=${CFG.sttContext ? 'on' : 'off'}`, wav, true)).json();
      transcript = j.transcript;
    }
    S.busy = false;
    if (!transcript) {
      $('#mic').disabled = false;
      status('idle', 'Ready');
      return toast("Couldn't hear anything. Try again closer to the phone.");
    }
    await turn(transcript);
  } catch (e) {
    toast(e.message);
    status('idle', 'Ready');
    S.busy = false;
    $('#mic').disabled = false;
  }
}

// ---------- Traffic noise generator ----------
let noise = null;
function toggleNoise() {
  const b = $('#noiseBtn');
  if (noise) {
    noise.src.stop();
    noise.ctx.close();
    noise = null;
    $('#noiseTxt').textContent = 'Traffic Noise: Off';
    b.classList.remove('on');
    return;
  }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.2 + 0.05 * Math.sin(i / 38) * (Math.sin(i / 20000) > 0.5 ? 1 : 0.2);
  }
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  src.buffer = buf;
  src.loop = true;
  g.gain.value = 0.5;
  src.connect(g);
  g.connect(ctx.destination);
  src.start();
  noise = { ctx, src };
  $('#noiseTxt').textContent = 'Traffic Noise: On';
  b.classList.add('on');
  toast('Traffic noise playing from your speaker. Speak over it to test accuracy.');
}

// ---------- Gnani Studio Modal & Config ----------
function syncGnaniUI() {
  const dot = $('#gnaniDot');
  dot.className = 'dot' + (CFG.hasKey ? ' ok' : CFG.mockMode ? ' sim' : '');
  $('#gnaniLabel').textContent = CFG.hasKey ? `Gnani · ${CFG.voice}` : CFG.mockMode ? 'Preview Mode' : 'Gnani Setup';
  $('#banner').hidden = CFG.hasKey || CFG.mockMode;
  $('#previewBar').hidden = !CFG.mockMode || CFG.hasKey;

  $('#keyBadge').textContent = CFG.hasKey ? 'Connected' : 'Key Missing';
  $('#keyBadge').className = 'tag' + (CFG.hasKey ? ' ok' : '');
  $('#localKeyBox').hidden = !CFG.isLocalhost;
  $('#ctxToggleBtn').textContent = `Context: ${CFG.sttContext ? 'ON (keyterms + topic)' : 'OFF (baseline)'}`;
  $('#ctxToggleBtn').classList.toggle('on', CFG.sttContext);

  const sel = $('#voiceSel');
  if (!sel.options.length) {
    sel.innerHTML = CFG.voices.map((v) => `<option value="${v}">${v}</option>`).join('');
  }
  sel.value = CFG.voice;
}

function openModal() { syncGnaniUI(); $('#gnaniModal').hidden = false; }
function closeModal() { $('#gnaniModal').hidden = true; }

$('#gnaniBtn').onclick = openModal;
$('#bannerConnect').onclick = openModal;
const openStackBtn = $('#openStudioFromStack');
if (openStackBtn) openStackBtn.onclick = openModal;
$('#exitPreviewBtn').onclick = () => { CFG.mockMode = false; syncGnaniUI(); openModal(); };
$('#closeModal').onclick = closeModal;
$('#gnaniModal').addEventListener('click', (e) => { if (e.target === $('#gnaniModal')) closeModal(); });

$('#bannerPreview').onclick = () => {
  CFG.mockMode = true;
  syncGnaniUI();
  toast('Offline UI Preview Mode enabled. Try the sample phrase chips below!');
};

$('#saveKeyBtn').onclick = async () => {
  const apiKey = $('#apiKeyInput').value.trim();
  if (!apiKey) return toast('Paste your Gnani API key first.');
  try {
    const r = await (await api('/api/gnani/config', { apiKey, overwrite: true })).json();
    CFG.hasKey = r.hasKey;
    CFG.mockMode = false;
    $('#apiKeyInput').value = '';
    syncGnaniUI();
    toast('Saved GNANI_API_KEY to .env!');
  } catch (e) { toast(e.message); }
};

$('#testConnBtn').onclick = async () => {
  const resEl = $('#testResult');
  resEl.textContent = 'Testing Evon + Timbre…';
  try {
    const r = await (await api('/api/gnani/test', { voice: CFG.voice })).json();
    if (r.ok) {
      resEl.textContent = `✓ Connected in ${r.latencyMs} ms (Evon OK${r.timbre?.ok ? `, Timbre ${r.timbre.voice} OK` : ''})`;
      resEl.style.color = '#2fe09a';
    } else {
      resEl.textContent = `✗ Failed (${r.evon?.error || 'Check key/network'})`;
      resEl.style.color = '#ff8486';
    }
  } catch (e) {
    resEl.textContent = `✗ ${e.message}`;
    resEl.style.color = '#ff8486';
  }
};

$('#voiceSel').onchange = async (e) => {
  CFG.voice = e.target.value;
  syncGnaniUI();
  if (CFG.isLocalhost) { try { await api('/api/gnani/config', { voice: CFG.voice }); } catch { /* */ } }
};

$('#previewVoiceBtn').onclick = () => {
  if (!CFG.hasKey) return toast('Add your Gnani API key to preview Timbre voices.');
  speak(`Namaste, main ClaimSathi hoon. Voice ${CFG.voice} ready hai.`);
};

$('#ctxToggleBtn').onclick = async () => {
  CFG.sttContext = !CFG.sttContext;
  syncGnaniUI();
  if (CFG.isLocalhost) { try { await api('/api/gnani/config', { sttContext: CFG.sttContext }); } catch { /* */ } }
};

$('#sttModeGroup').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-stt]');
  if (!btn) return;
  CFG.sttMode = btn.dataset.stt;
  [...$('#sttModeGroup').children].forEach((b) => b.classList.toggle('active', b === btn));
});

// ---------- Mic & Control Wiring ----------
const mic = $('#mic');
mic.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (CFG.tapMode) {
    if (rec) stopRec();
    else startRec();
    return;
  }
  mic.setPointerCapture(e.pointerId);
  startRec();
});
['pointerup', 'pointercancel'].forEach((ev) => mic.addEventListener(ev, () => { if (!CFG.tapMode) stopRec(); }));
mic.addEventListener('contextmenu', (e) => e.preventDefault());

$('#modeBtn').onclick = () => {
  CFG.tapMode = !CFG.tapMode;
  $('#modeBtn').textContent = `Mode: ${CFG.tapMode ? 'Tap' : 'Hold'}`;
  $('#hint').textContent = CFG.tapMode ? 'Tap to talk' : 'Hold or Space';
};

addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
    e.preventDefault();
    if (CFG.tapMode) { if (rec) stopRec(); else startRec(); }
    else startRec();
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !CFG.tapMode && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) stopRec();
});

$('#typed').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#typedIn').value.trim();
  if (v && !S.busy) { $('#typedIn').value = ''; turn(v); }
});
$('#noiseBtn').onclick = toggleNoise;
$('#resumeBtn').onclick = () => { if (!S.busy) turn('Help is arranged, please continue the claim.', { resume: true }); };
$('#resetBtn').onclick = () => {
  stopSpeaking();
  S = fresh();
  prev = {};
  $('#chat').innerHTML = '';
  greet();
  renderClaim();
};
$('#copyBtn').onclick = () => {
  navigator.clipboard.writeText(JSON.stringify({ claim_reference: S.claimId, ...S.claim }, null, 2));
  toast('Claim JSON copied to clipboard');
};
$('#dlBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ claim_reference: S.claimId, ...S.claim }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${S.claimId || 'claim'}.json`;
  a.click();
};

$('#chips').innerHTML = SAMPLES.map((s, i) =>
  `<button type="button" data-idx="${i}" class="${s.danger ? 'danger-chip' : ''}">${s.label}</button>`
).join('');
$('#chips').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-idx]');
  if (btn && !S.busy) turn(SAMPLES[Number(btn.dataset.idx)].text);
});

function greet() {
  bubble('agent', 'Hi, I\u2019m ClaimSathi. Hold the button and tell me what happened, in any language. If anyone is hurt, tell me first.');
}

fetch('/api/health').then((r) => r.json()).then((h) => {
  CFG.hasKey = !!h.hasKey;
  CFG.isLocalhost = !!h.isLocalhost;
  CFG.voice = h.voice || CFG.voice;
  if (Array.isArray(h.voices)) CFG.voices = h.voices;
  CFG.sttContext = h.sttContext !== false;
  syncGnaniUI();
}).catch(() => syncGnaniUI());

greet();
renderClaim();
