# Tuktuki AI

**Live:** https://sadekmiadev.github.io/tuktuki-ai/

A professional AI chatbot web app created by **MD. Sadek Mia** — vanilla
HTML/CSS/JS frontend, Express.js backend, powered by Google Gemini with
free Groq and OpenRouter models as backup. It answers in English, Bangla and
Banglish, generates and edits images, and knows about its creator,
Orivion Tech and their projects (see `backend/knowledge.js`).

## Features

### Chat
- Streaming replies — words appear as they are generated
- Multi-model picker (Claude-style) with effort levels: **Fast / Medium / Complex**
- Models, sorted by provider: **Auto**, Flash Lite, Helium, Hydrogen,
  Gemma 4 26B/31B (Google direct), GPT-OSS 120B/20B and Qwen3.8 27B
  (Groq), NVIDIA Nemotron, GLM 5.3, Particle-1, Flint 1.1 (OpenRouter)
  — each shows its provider and free daily limit in the picker
- **Auto mode** routes every question to the best model and automatically
  falls back through the others if one is busy or out of quota
- Provider badge on every reply (e.g. `via Flash Lite`, `via Groq`, `via NVIDIA`)
- Automatic retry when the free server is waking up, so messages are not lost
- Markdown replies with syntax-highlighted code blocks and copy buttons
- Regenerate, retry on error, stop generation, export chat as **PDF**
- Bangla voice input (Chrome/Android), `Enter` to send, `Ctrl/⌘ + K` new chat

### Images
- Attach an image and ask about it — the AI can see and describe it
- Generate images just by asking ("ekta cute cat image banai deo")
- Edit uploaded images ("ei pic ta shundor kore edit kore deo")
- Image model chain: **Gemini image → Cloudflare FLUX → OVH SDXL**
  (all free tiers, automatic fallback, download button on every image)

### Interface
- Clean dark/light themes (follows your system, remembers your choice, no flash)
- Fully responsive on mobile, tablet and PC — keyboard-safe composer,
  safe-area aware, bottom-sheet model picker on mobile
- Sidebar with chat search, **pin**, **rename** and **delete**
- Editable profile — your name, subtitle and photo
- Opens on a fresh New Chat every time; history stays in the list
- Clean home screen with creator info only
- Backend status indicator (Online / Waking up / Offline) with automatic
  warm-up and self-recovery so the first reply is fast

### Safety
- API keys stay on the backend only — never in the browser or in git
- Per-IP rate limiting, input validation, request timeouts
- Friendly error messages; provider errors are logged server-side only

## Project structure

```
tuktuki-ai/
├── frontend/            # edit the UI here
│   ├── index.html
│   ├── style.css
│   └── script.js
├── docs/                # copy of frontend/ for GitHub Pages (auto-synced)
├── backend/
│   ├── server.js        # Express API: POST /chat, POST /image, GET /health
│   ├── knowledge.js     # persona, company/people info, FAQs — edit this
│   ├── test/            # backend tests (npm test, no API key needed)
│   ├── package.json
│   └── .env.example
├── scripts/
│   └── sync-frontend-to-docs.js
├── package.json         # convenience scripts (start/test/check/sync-docs)
├── LICENSE
└── README.md
```

## Run locally

You need Node.js 18+ and a free Gemini API key from
[Google AI Studio](https://aistudio.google.com/apikey).

**Terminal 1 — backend:**

```bash
cd backend
cp .env.example .env   # then put your keys in .env
npm install
npm start              # http://localhost:5000
```

**Terminal 2 — frontend:**

```bash
cd frontend
npx serve .            # http://localhost:3000
```

Open http://localhost:3000 — the frontend auto-detects localhost and
talks to your local backend. On the live site it talks to Render.

## Environment variables

Set these in `backend/.env` locally, and in your host's dashboard
(e.g. Render → Environment) in production. Never commit `.env`.

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google Gemini API key |
| `GEMINI_MODEL` | No | Default Gemini model (`gemini-3.5-flash-lite`) |
| `GROQ_API_KEY` | No | Enables fast free Groq models (GPT-OSS 120B/20B, Qwen3.8 27B) |
| `OPENROUTER_API_KEY` | No | Enables free OpenRouter models (NVIDIA, GLM, Particle, Flint) |
| `OPENROUTER_MODEL` | No | Main OpenRouter model (`nvidia/nemotron-3.5-super-vl:free`) |
| `CLOUDFLARE_ACCOUNT_ID` | No | Cloudflare Workers AI account (free FLUX images) |
| `CLOUDFLARE_API_TOKEN` | No | Cloudflare Workers AI token |
| `IMAGE_MODEL` | No | Gemini image model (`gemini-2.5-flash-image`) |
| `ALLOWED_ORIGIN` | Production | Your frontend origin, e.g. `https://sadekmiadev.github.io` |
| `PORT` | No | Backend port (`5000`) |
| `NODE_ENV` | Production | `production` |

Free-tier notes: Gemini Flash Lite allows about 500 requests/day,
OpenRouter free models share 50 requests/day, Cloudflare Workers AI
gives 10,000 free neurons/day (dozens of FLUX images). The model chain
falls back automatically when a limit is reached.

## Deploy

- **Frontend:** GitHub Pages serves the `docs/` folder. After editing
  `frontend/`, run `npm run sync-docs` before committing so `docs/`
  stays in sync.
- **Backend:** deploy the `backend/` folder to Render (or any Node host)
  with start command `npm start`, and set the environment variables above.
- **Push:** `git add . && git commit -m "Update" && git push origin main`
  (`.env` and `node_modules` are gitignored).

## Tests

```bash
npm test    # backend tests, no API key needed
npm run check
```

## License

MIT © MD. Sadek Mia
