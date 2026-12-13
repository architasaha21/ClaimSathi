const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../lib');
const WS = require('../ws');

test('vehicle normalisation', () => {
  assert.deepEqual(L.normVehicle('ka05mx4321'), { value: 'KA 05 MX 4321', valid: true });
  assert.equal(L.normVehicle('KA 5 MK 4321').value, 'KA 05 MK 4321');
  assert.equal(L.normVehicle('MH12AB1234').valid, true);
  assert.equal(L.normVehicle('22 BH 1234 AA').valid, true);
  assert.equal(L.normVehicle('KA 05 MX 43').valid, false);
  assert.equal(L.normVehicle('hello').valid, false);
});

test('vehicle state lookup', () => {
  assert.equal(L.vehicleState('KA 05 MX 4321'), 'Karnataka');
  assert.equal(L.vehicleState('22 BH 1234 AA'), 'Bharat Series');
  assert.equal(L.vehicleState('ZZ 01 AA 1111'), null);
});

test('policy normalisation', () => {
  assert.equal(L.normPolicy('pol-2291 7734').value, 'POL22917734');
  assert.equal(L.normPolicy('abc').valid, false);
  assert.equal(L.normPolicy('ABCDEFGH').valid, false);
});

test('spoken digits collapse', () => {
  assert.equal(L.collapseSpoken('K A zero five M X four three two one'), 'K A 0 5 M X 4 3 2 1');
  assert.equal(L.collapseSpoken('double four teen'), '44 3');
  assert.equal(L.collapseSpoken('triple five'), '555');
  assert.equal(L.collapseSpoken('४३२१'), '4321');
});

test('injury hint: positives', () => {
  for (const t of ['driver is hurt badly', 'he is bleeding', 'ek aadmi ghayal hai', 'बाइक वाले को चोट लगी है', 'need an ambulance', 'ಗಾಯ ಆಗಿದೆ'])
    assert.equal(L.injuryHint(t), true, t);
});

test('injury hint: negated or unrelated', () => {
  for (const t of ['koi ghayal nahi hai', 'nobody is hurt', 'कोई घायल नहीं', 'bike ka mudguard toot gaya'])
    assert.equal(L.injuryHint(t), false, t);
});

test('spoken ID + speechify', () => {
  assert.equal(L.spokenId('KA 05 MX 4321'), 'K A, zero five, M X, four three two one');
  const s = L.speechify('Vehicle KA 05 MX 4321 and policy POL2291.', { policy_number: 'POL2291' });
  assert.match(s, /K A, zero five/);
  assert.match(s, /P O L two two nine one/);
});

test('missing fields', () => {
  assert.equal(L.missingFields({}).length, 7);
  const full = { injuries: 'no', policy_number: 'X1', vehicle_number: 'v', incident_time: '21:40', location: 'l', damaged_parts: ['a'], third_party: 'none' };
  assert.deepEqual(L.missingFields(full), []);
  assert.deepEqual(L.missingFields({ ...full, damaged_parts: [] }), ['damaged_parts']);
});

test('guard strips promises', () => {
  const g = L.guardReply('Got it. Your claim will be approved. Where did it happen?');
  assert.doesNotMatch(g, /will be approved/);
  assert.match(g, /Where did it happen/);
  assert.equal(L.guardReply('Where did it happen?'), 'Where did it happen?');
});

test('json parse tolerates fences', () => {
  assert.deepEqual(L.parseJson('```json\n{"a":1}\n```'), { a: 1 });
});

test('websocket RFC 6455 frame encode/parse roundtrip', () => {
  const payload = Buffer.from('hello prisma stream');
  const maskedFrame = WS.encodeFrame(0x2, payload, true);
  const { frames, rest } = WS.parseFrames(maskedFrame);
  assert.equal(rest.length, 0);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].opcode, 0x2);
  assert.equal(frames[0].payload.toString('utf8'), 'hello prisma stream');
});
