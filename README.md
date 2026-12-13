# ClaimSathi 🚨 — Say It. We File It.

> **Roadside Voice Claim Intake for Motor Insurance Accidents**  
> Built for **HackOdisha 6.0 · Gnani AI Track (Problem Statement 2)**

[![Node.js >=18](https://img.shields.io/badge/Node.js-%3E%3D18-3ddc97?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-ffb020?style=flat-square)](./package.json)
[![Gnani AI Platform](https://img.shields.io/badge/Gnani%20AI-Prisma%20%7C%20Evon%20%7C%20Timbre-58a6ff?style=flat-square)](https://app.gnani.ai/voice)
[![Tests](https://img.shields.io/badge/tests-18%20passing-2fe09a?style=flat-square)](#automated-tests)

After a road accident, standing beside loud traffic trying to type a policy number, vehicle registration, location, and third-party details into a mobile form leads to typos, missing fields, and stalled claims — or worse, delayed emergency care if someone is injured.

**ClaimSathi** turns roadside claim intake into a single-button, multilingual voice conversation powered natively by the **Gnani AI Platform** (**Prisma v3.0** STT, **Evon v3.5** LLM, **Timbre v3.0** TTS) — with **no Agent Builder** and **zero third-party runtime dependencies**.

---

## ✨ Key Capabilities

| Requirement | How ClaimSathi Solves It |
|---|---|
| **Multilingual & Hinglish Voice Intake** | Hold (or tap) one button and speak naturally in Hindi, English, Hinglish, or supported Indian languages (`indic-auto`). |
| **Exact Indian ID Validation** | Converts spoken digits/letters (`"K A zero five M X four three two one"`, `"double four"`, Hindi numerals) into validated Indian HSRP (`KA 05 MX 4321`) & Bharat Series (`22 BH 1234 AA`) plates and alphanumeric policy numbers. Invalid IDs are rejected and re-asked, never saved. |
| **Injury-First 112 Escalation** | Double-layered injury detection combines **Evon v3.5** extraction with a negation-aware multilingual regex safety net (`"chot lagi hai"` → triggers 112; `"koi ghayal nahi"` → no false alarm). Pauses the claim and displays an SOS view with a one-tap `tel:112` call button. |
| **Character-by-Character Read-back & Voice Corrections** | Reads back all 7 captured fields with every registration and policy ID spelled out character by character (`"K A, zero five, M K, four three two one"`). Spoken patches like `"nahi, MX nahi, MK"` update only the corrected field. |
| **Zero-Promise Compliance Guard** | System prompts forbid promising claim approval, payout amounts, or fault attribution — backed by a server-side regex sentence filter that strips any violating statement. |
| **Live HSRP Plate & 7-Field Dossier UI** | Real-time Indian number plate (with state/Bharat-series badge), 3-stage stepper (`Intake` → `Read-back` → `Filed`), 7-field checklist, live audio waveform visualizer, and 3-tab glassmorphic website layout. |
| **Gnani Integration Studio & Traffic Noise Lab** | Built-in synthetic traffic noise generator for noisy accuracy testing, live A/B toggle for Prisma STT context hints, 13 selectable Timbre v3.0 neural voices, live connection tester, and optional Offline UI Preview Mode. |

---

## 🏗️ Architecture

```
Browser (Web Audio API → 16 kHz mono WAV / raw PCM)
   ├── POST /api/stt          → Gnani Prisma v3.0  (REST STT, indic-auto, keyterms + topic)
   ├── WS   /api/stt/stream   → Gnani Prisma v3.0  (Zero-dep RFC 6455 relay → wss://api.vachana.ai/stt/v3/stream)
   ├── POST /api/turn         → Gnani Evon v3.5    (Pass 1: grounded JSON extraction · Pass 2: spoken reply)
   └── POST /api/tts          → Gnani Timbre v3.0  (24 kHz linear PCM WAV synthesis)
          │
          ▼
Node.js Server (server.js + lib.js + ws.js — 0 npm dependencies)
   ├── Deterministic State Machine (collect → invalid / paused / confirm → done)
   ├── Server-side ID Normalizer & Injury Safety Net
   ├── 429 / 503 Retry Backoff + Per-IP Daily Rate Limit
   └── Server-side .env API Key Isolation
```

> **Core design principle:** *Put the workflow in code and use the LLM for language.*  
> Evon v3.5 only extracts structured turn updates and phrases calm replies; deterministic JavaScript code decides validation, 112 escalation, read-back, and claim filing.

---

## 🗂️ Project Structure

```text
claimsathi/
├── server.js                  # HTTP server, Gnani API orchestration, state machine, WS relay, diagnostics
├── lib.js                     # Pure helpers: vehicle/policy normalization, spoken digits, injury net, promise guard
├── ws.js                      # Zero-dependency RFC 6455 WebSocket server/client for Prisma streaming
├── public/
│   ├── index.html             # Multi-scroll product homepage with Three.js 3D acoustic mesh & zoom reveals
│   ├── home.css               # Homepage editorial layout, scroll-zoom animations, and responsive grid
│   ├── home.js                # Three.js WebGL visual (with 2D fallback), scroll spy, and 3D tilt card
│   ├── app.html               # Dedicated distraction-free voice claim workbench (/app)
│   ├── style.css              # Workbench UI, HSRP plate, waveform, emergency view, Studio modal
│   └── app.js                 # Web Audio capture, WAV encoder, WS streaming fallback, and UI state
├── test/
│   ├── lib.test.js            # Unit tests for IDs, spoken digits, injury net, promise guard, WS framing
│   └── flow.test.js           # End-to-end flow tests against a local mock Gnani server
├── .env.example               # Environment variable template
├── Dockerfile                 # Node 20 Alpine container for HTTPS deployment (Render / Railway / Fly)
├── DEVFOLIO_DESCRIPTION.txt   # Hackathon submission summary
└── package.json               # Scripts & metadata (Node >= 18, zero external dependencies)
```

---

## 🚀 Quick Start

### 1. Configure your Gnani AI key
Get a single API key covering **Prisma**, **Evon**, and **Timbre** from [app.gnani.ai/voice](https://app.gnani.ai/voice).

```bash
cp .env.example .env
# Edit .env and set GNANI_API_KEY=your-key-here
```

### 2. Run locally
```bash
node server.js
# ClaimSathi on http://localhost:3000
```

> **Tip:** You can also start `node server.js` first, open `http://localhost:3000`, click **Connect Gnani AI**, paste your key on `localhost`, click **Save to .env**, and run **⚡ Test Live Gnani Connection** right from the browser.

### 3. Docker (for HTTPS deployment)
Mobile browsers require `https://` (or `localhost`) for microphone access:

```bash
docker build -t claimsathi .
docker run -p 3000:3000 --env-file .env claimsathi
```

---

## ⚙️ Environment Variables

| Variable | Default | Description |
|---|---|---|
| `GNANI_API_KEY` | *(required)* | Your Gnani Vachana API key (`X-API-Key-ID`) |
| `GNANI_BASE_URL` | `https://api.vachana.ai` | Gnani API base URL |
| `PORT` | `3000` | Local HTTP server port |
| `TTS_VOICE` | `Shivani` | Default Timbre v3.0 voice (`Shivani`, `Avinash`, `Lakshmi`, `Kalpana`, `Shubham`, `Prakash`, `Devansh`, `Yashraj`, `Chetana`, `Vasudha`, `Riyaa`, `Tarika`, `Harshad`) |
| `STT_CONTEXT` | `on` | Send motor-claim `keyterms` & `topic` hints to Prisma v3.0 (`on` / `off`) |
| `DAILY_LIMIT` | `400` | Per-IP daily API request cap for public demos |
| `TZ_NAME` | `Asia/Kolkata` | Timezone used to resolve relative dates (`aaj`, `kal`) and timestamps |

---

## 🔌 API Endpoints

| Method & Path | Purpose |
|---|---|
| `GET /api/health` | Returns server status, whether `GNANI_API_KEY` is set, active voice, and model IDs |
| `POST /api/stt?context=on\|off` | Accepts 16 kHz mono WAV audio and returns `{ transcript, lang }` via **Prisma v3.0** |
| `WS /api/stt/stream` | Relays live 16 kHz PCM frames to `wss://api.vachana.ai/stt/v3/stream` |
| `POST /api/turn` | Runs grounded extraction + deterministic state machine + reply generation via **Evon v3.5** |
| `POST /api/tts` | Synthesizes spoken replies via **Timbre v3.0** (`audio/wav`, 24 kHz) |
| `POST /api/gnani/test` | Live connectivity & latency check for Evon v3.5 and Timbre v3.0 |
| `POST /api/gnani/config` | Localhost-only configuration endpoint to save key/voice/context settings to `.env` |

---

## 🧪 Automated Tests

```bash
npm test
```

Runs **18 automated tests** across `test/lib.test.js` and `test/flow.test.js`:
- Indian HSRP & Bharat Series vehicle registration normalization + state code lookup
- Policy ID normalization & invalid ID rejection
- Spoken digit & Hindi numeral collapsing (`"double four teen"` → `"44 3"`, `"४३२१"` → `"4321"`)
- Multilingual injury keyword safety net (positives + negated false-alarm immunity)
- Character-by-character TTS ID spelling (`speechify`)
- Promise/fault compliance sentence filter (`guardReply`)
- RFC 6455 WebSocket frame encoding & masked parsing round-trip
- End-to-end claim flow (`hurt` → `112` pause, invalid ID rejection, `MX → MK` correction during read-back, confirmation reference `CLM-YYYYMMDD-XXXX`) against a local mock Gnani server

---

## 🛡️ Guardrails & Demo Notes
- **Synthetic Data Only**: All sample policies (`POL229177`) and registrations (`KA 05 MX 4321`, `MH 12 AB 1234`) are synthetic demo examples.
- **No Agent Builder**: Uses raw Gnani Platform APIs (`Prisma v3.0`, `Evon v3.5`, `Timbre v3.0`) directly.
- **Confirmed Claims Storage**: Confirmed claims append locally to `data/claims.jsonl` (gitignored).

---

Built for **HackOdisha 6.0** · ClaimSathi
