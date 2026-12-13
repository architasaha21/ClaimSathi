'use strict';
// Pure, testable helpers: ID normalisation, injury safety net, speech formatting.

const REQUIRED = ['injuries', 'policy_number', 'vehicle_number', 'incident_time', 'location', 'damaged_parts', 'third_party'];

const TIMBRE_VOICES = [
  'Shivani', 'Avinash', 'Lakshmi', 'Kalpana', 'Shubham', 'Prakash',
  'Devansh', 'Yashraj', 'Chetana', 'Vasudha', 'Riyaa', 'Tarika', 'Harshad',
];

const STATE_CODES = {
  AN: 'Andaman & Nicobar', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam',
  BR: 'Bihar', CG: 'Chhattisgarh', CH: 'Chandigarh', DD: 'Dadra & Nagar Haveli',
  DL: 'Delhi', DN: 'Dadra & Nagar Haveli', GA: 'Goa', GJ: 'Gujarat',
  HP: 'Himachal Pradesh', HR: 'Haryana', JH: 'Jharkhand', JK: 'Jammu & Kashmir',
  KA: 'Karnataka', KL: 'Kerala', LA: 'Ladakh', LD: 'Lakshadweep',
  MH: 'Maharashtra', ML: 'Meghalaya', MN: 'Manipur', MP: 'Madhya Pradesh',
  MZ: 'Mizoram', NL: 'Nagaland', OD: 'Odisha', OR: 'Odisha',
  PB: 'Punjab', PY: 'Puducherry', RJ: 'Rajasthan', SK: 'Sikkim',
  TN: 'Tamil Nadu', TR: 'Tripura', TS: 'Telangana', TG: 'Telangana',
  UK: 'Uttarakhand', UP: 'Uttar Pradesh', WB: 'West Bengal',
};

const NUM_WORDS = {
  zero: 0, shunya: 0, sifar: 0, one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4,
  five: 5, paanch: 5, panch: 5, six: 6, chhe: 6, chah: 6, cheh: 6, seven: 7, saat: 7, eight: 8, aath: 8, ath: 8,
  nine: 9, nau: 9, nav: 9,
  'शून्य': 0, 'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5, 'छह': 6, 'छः': 6, 'सात': 7, 'आठ': 8, 'नौ': 9,
};

// "K A zero five M X double four three" -> "K A 0 5 M X 4 4 3". A HINT for the LLM, never trusted blindly.
function collapseSpoken(text) {
  const dev = '०१२३४५६७८९';
  let t = String(text || '').replace(/[०-९]/g, (c) => dev.indexOf(c));
  const tokens = t.split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i].toLowerCase().replace(/[.,]/g, '');
    if (['double', 'dubal', 'डबल'].includes(w) || ['triple', 'ट्रिपल'].includes(w)) {
      const n = ['triple', 'ट्रिपल'].includes(w) ? 3 : 2;
      const nxt = (tokens[i + 1] || '').replace(/[.,]/g, '');
      const d = NUM_WORDS[nxt.toLowerCase()] ?? (/^\d$/.test(nxt) ? nxt : /^[A-Za-z]$/.test(nxt) ? nxt.toUpperCase() : null);
      if (d !== null) { out.push(String(d).repeat(n)); i++; continue; }
    }
    out.push(w in NUM_WORDS ? String(NUM_WORDS[w]) : tokens[i]);
  }
  return out.join(' ');
}

function normVehicle(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  let m = s.match(/^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{4})$/);
  if (m) return { value: `${m[1]} ${m[2].padStart(2, '0')} ${m[3]} ${m[4]}`, valid: true };
  m = s.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/); // Bharat series
  if (m) return { value: `${m[1]} BH ${m[3]} ${m[4]}`, valid: true };
  return { value: s, valid: false };
}

function vehicleState(plate) {
  const s = String(plate || '').trim().toUpperCase();
  if (/^\d{2}\s+BH\b/.test(s)) return 'Bharat Series';
  const m = s.match(/^([A-Z]{2})\b/);
  return m && STATE_CODES[m[1]] ? STATE_CODES[m[1]] : null;
}

function normPolicy(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return { value: s, valid: s.length >= 6 && s.length <= 20 && /\d/.test(s) };
}

const HURT = /(hurt|injur|bleed|blood|unconscious|ambulance|fractur|chot\b|chott|ghayal|zakh?m|khoon|behosh|चोट|घायल|खून|ज़?ख़?्म|जख्म|बेहोश|जखमी|ಗಾಯ|காயம்|గాయం|জখম|ઈજા|പരിക്ക്|ਸੱਟ)/i;
const NEG = /(\bno\b|nobody|none|\bnot\b|nahi|nahin|\bnai\b|नहीं|नही|இல்லை|లేదు|ಇಲ್ಲ|ഇല്ല|নেই|નથી|ਨਹੀਂ)/i;

// true = someone is (probably) hurt. Negated mentions ("koi ghayal nahi") do not trigger; the LLM decides those.
function injuryHint(text) {
  const t = String(text || '');
  return HURT.test(t) && !NEG.test(t);
}

const DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
// "KA 05 MX 4321" -> "K A, zero five, M X, four three two one" so Timbre reads every character.
function spokenId(id) {
  return String(id).trim().split(/\s+/).map((g) =>
    g.split('').map((c) => (/\d/.test(c) ? DIGIT_WORDS[+c] : c)).join(' ')).join(', ');
}

function speechify(text, claim = {}) {
  let s = String(text);
  for (const key of ['vehicle_number', 'policy_number']) {
    const v = claim[key];
    if (v) s = s.split(v).join(spokenId(v));
  }
  return s.replace(/\b[A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{4}\b/g, (m) => spokenId(m));
}

function missingFields(claim) {
  return REQUIRED.filter((k) => {
    const v = claim[k];
    return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  });
}

// Hard guard: the agent never promises approval, amount or fault.
const PROMISE = /(will be (approved|paid|settled)|is approved|you will (get|receive)|guarantee|not your fault|your fault|fault (is|lies)|₹\s?\d|rs\.?\s?\d|मंजूर हो|पैसे मिल)/i;
function guardReply(reply) {
  const parts = String(reply).split(/(?<=[.!?।])\s+/);
  const kept = parts.filter((p) => !PROMISE.test(p));
  if (kept.length === parts.length) return reply;
  return (kept.join(' ') + ' The insurer will review the claim; I cannot comment on approval, amount or fault.').trim();
}

function parseJson(text) {
  const s = String(text || '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('no json');
  return JSON.parse(s.slice(a, b + 1));
}

module.exports = {
  REQUIRED, TIMBRE_VOICES, STATE_CODES,
  collapseSpoken, normVehicle, vehicleState, normPolicy,
  injuryHint, spokenId, speechify, missingFields, guardReply, parseJson,
};
