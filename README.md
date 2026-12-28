# Tuktuki AI

**Live:** https://sadekmiadev.github.io/tuktuki-ai/

A professional AI chatbot web app created by **MD. Sadek Mia** — vanilla
HTML/CSS/JS frontend, Express.js backend, powered by Google Gemini with
free Groq and OpenRouter models as backup. It answers in English, Bangla
and Banglish, reads images and PDF/text files, generates and edits
images, and knows about its creator, Orivion Tech and their projects
(see `backend/knowledge.js`).

## Features

### Chat
- Streaming replies — words appear as they are generated
- Multi-model picker (Claude-style) with effort levels: **Fast / Medium / Complex**
- Models: **Auto**, Flash Lite, Helium, GPT-OSS 120B, Qwen3.8 27B,
  NVIDIA Nemotron — each shows its provider and free daily limit
- **Auto mode**: normal chat goes to Flash Lite, hard/coding questions go
  to Helium, with automatic fallback through Groq and OpenRouter models
  if one is busy or out of quota
- **Manual selection** answers only from the chosen model; if its free
  limit is finished, a clear message says so
- Provider label on every reply (e.g. `via Flash Lite`, `via Helium`,
  `via GPT-OSS 120B`, `via Qwen3.8 27B`, `via NVIDIA`)
- Automatic retry when the free server is waking up, so messages are not lost
- Markdown replies with syntax-highlighted code blocks and copy buttons
- Regenerate, retry on error, stop generation, export chat as **PDF**
- Bangla voice input (Chrome/Android), `Enter` to send, `Ctrl/⌘ + K` new chat
- Keyboard stays open after sending on mobile; auto-scroll while typing

### Files and images
- Attach **images** and ask about them — the AI can see and describe them
- Attach **PDF** files — the AI reads and answers from them
- Attach **text/code files** (.txt, .md, .csv, .json, .js, .py, .html,
  .css, .php) — content is added to your message
- Generate images just by asking ("ekta cute cat image banai deo")
- Edit uploaded images ("ei pic ta shundor kore edit kore deo")
- Image model chain: **Gemini image → Cloudflare FLUX → OVH SDXL**
  (all free tiers, automatic fallback, download button on every image)

### Interface
- Tuktuki AI logo (purple–teal spark) in the sidebar, home screen and tab icon
- Clean home screen with creator info only
- Dark/light themes (follows your system, remembers your choice, no flash)
- Fully responsive on mobile, tablet and PC — keyboard-safe composer,
  safe-area aware, bottom-sheet model picker on mobile
- Sidebar with chat search, **pin**, **rename** and **delete**
  (professional delete confirmation dialog)
- Editable profile — your name, subtitle and photo
- Opens on a fresh New Chat every time; history stays in the list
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
│   ├── script.js
│   └── logo.webp
├── docs/                # copy of frontend/ for GitHub Pages (auto-synced)
├── backend/
│   ├── server.js        # Express API: POST /chat, POST /image, GET /health
│   ├── knowledge.js     # persona, company/people info, FAQs — edit this
│   ├── test/            # backend tests (npm test, no API key needed)
│   ├── package.json
│   └── .env.example
├── scripts/
│   └── sync-frontend-to-docs.js
├── package.json
├── LICENSE
└── README.md
```

After editing anything in `frontend/`, run `npm run sync-docs` so the
GitHub Pages copy in `docs/` stays identical.

## Run locally

Terminal 1 — backend:

```powershell
cd "E:\Tuktuki-AI Project\tuktuki-ai\backend"
npm start
```

Terminal 2 — frontend:

```powershell
cd "E:\Tuktuki-AI Project\tuktuki-ai\frontend"
npx serve .
```

Open http://localhost:3000 — the frontend talks to
`http://localhost:5000` locally and to the Render backend when deployed.

## Environment variables

Set these in `backend/.env` locally, and in your host's dashboard
(e.g. Render → Environment) in production. Never commit `.env`.

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google Gemini API key (Flash Lite, Helium, images, PDF) |
| `GEMINI_MODEL` | No | Main Gemini model (`gemini-3.5-flash-lite`) |
| `GEMINI_THINKING_LEVEL` | No | `minimal`/`low`/`medium`/`high`/`off` |
| `FAST_MODEL` | No | Fast model for everyday chat |
| `HELIUM_MODEL` | No | Smart model for hard questions (`gemini-helium`) |
| `GROQ_API_KEY` | No | Enables fast free Groq models (GPT-OSS 120B, Qwen3.8 27B) |
| `OPENROUTER_API_KEY` | No | Enables free OpenRouter model (NVIDIA Nemotron) |
| `OPENROUTER_MODEL` | No | Main OpenRouter model (`nvidia/nemotron-3.5-super-vl:free`) |
| `CLOUDFLARE_ACCOUNT_ID` | No | Cloudflare Workers AI account (free FLUX images) |
| `CLOUDFLARE_API_TOKEN` | No | Cloudflare Workers AI token |
| `IMAGE_MODEL` | No | Gemini image model (`gemini-2.5-flash-image`) |
| `ALLOWED_ORIGIN` | Yes (prod) | Frontend origin, e.g. `https://sadekmiadev.github.io` |
| `PORT` | No | Backend port (default `5000`) |
| `NODE_ENV` | No | `development` locally, `production` on the host |

Free-tier notes: Gemini Flash Lite 500/day, Helium 20/day, each Groq
model 100/day, OpenRouter free models share 50/day, Cloudflare FLUX
about 50–60 images/day. Auto mode falls back across providers so a
finished limit on one does not stop replies.

## Deploy

- **Frontend:** GitHub Pages serves `docs/` from the `main` branch.
- **Backend:** Render (free) runs `node server.js` from `backend/`.
  The free instance sleeps when idle; the frontend wakes it up and
  retries automatically. A keep-alive ping (e.g. UptimeRobot hitting
  `/health` every 5 minutes) keeps it awake.
- Push to `main` and both redeploy automatically.

## Tests

```powershell
npm run check   # syntax check
npm test        # backend tests
```

## License

MIT — see `LICENSE`. Created by MD. Sadek Mia.
