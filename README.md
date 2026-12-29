<p align="center">
  <img src="docs/logo.webp" alt="Tuktuki AI logo" width="96" />
</p>

<h1 align="center">Tuktuki AI</h1>

<p align="center">
  A professional multi-model AI chatbot for web and Android, created by
  <strong>MD. Sadek Mia</strong>.
</p>

<p align="center">
  <a href="https://sadekmiadev.github.io/tuktuki-ai/"><strong>🌐 Live Web App</strong></a>
  ·
  <a href="https://github.com/sadekmiadev/tuktuki-ai/releases/latest/download/tuktuki-ai.apk"><strong>📱 Download Android App</strong></a>
  ·
  <a href="https://github.com/sadekmiadev/tuktuki-ai"><strong>💻 GitHub Repository</strong></a>
</p>

<p align="center">
  Chat in English, Bangla or Banglish · Read images and files · Generate images ·
  Fast free models with automatic fallback
</p>

---

## About

Tuktuki AI is a responsive AI chatbot web application with a matching
Android app. The frontend is built with vanilla HTML, CSS and JavaScript,
while the backend uses Node.js and Express.

The chatbot can answer questions, help with coding and writing, read
uploaded images and files, generate images, and respond in the user's
language. It also includes a custom knowledge base about its creator,
Orivion Tech and related projects.

## Links

| Platform | Link |
|---|---|
| Live web app | [sadekmiadev.github.io/tuktuki-ai](https://sadekmiadev.github.io/tuktuki-ai/) |
| Android app | [Download the latest APK](https://github.com/sadekmiadev/tuktuki-ai/releases/latest/download/tuktuki-ai.apk) |
| Source code | [github.com/sadekmiadev/tuktuki-ai](https://github.com/sadekmiadev/tuktuki-ai) |
| Backend health check | [tuktuki-ai-1.onrender.com/health](https://tuktuki-ai-1.onrender.com/health) |

## Mobile app

The Android version is a **WebView-based hybrid app**. It opens the latest
live version of Tuktuki AI inside a native Android shell, so web updates are
available in the app without rebuilding the APK for every frontend change.

- Supports **Android 9 and later**
- Fully responsive on different phone screen sizes
- Same chat, models, image and file features as the web version
- Native file picker for images and documents
- Microphone permission support for voice input
- Smooth Claude-style sidebar animation
- Mobile keyboard closes after sending, giving the chat a full-screen view
- Custom Tuktuki AI launcher icon and splash screen
- Offline message with retry support

> The Android download link uses the latest GitHub Release. Upload the APK
> to a GitHub Release with the file name `tuktuki-ai.apk` to activate the
> direct download link.

## Features

### AI chat

- Streaming replies that appear as they are generated
- Claude-style multi-model picker with **Fast**, **Medium** and **Complex**
  effort levels
- Available models:
  - **Auto** — chooses the best model for the question
  - **Flash Lite** — fast everyday chat through Google Gemini
  - **Helium** — stronger model for hard and coding questions
  - **GPT-OSS 120B** — very fast replies through Groq
  - **Qwen3.8 27B** — fast chat and image understanding through Groq
  - **NVIDIA Nemotron** — additional free model through OpenRouter
- Provider and free-limit information shown under each model
- Auto mode sends normal chat to Flash Lite and harder questions to Helium
- Automatic fallback across providers when a model is busy or reaches its
  free limit
- Manual model selection replies only from the selected model
- Clear English message when a manually selected model reaches its free
  usage limit or cannot read an attached file
- Provider label on every reply, such as `via Flash Lite` or
  `via GPT-OSS 120B`
- Markdown formatting, syntax-highlighted code and copy buttons
- Stop generation, retry and regenerate options
- Bangla voice input on supported browsers and Android devices
- Automatic retry while the free backend is waking up

### Images and files

- Upload an image and ask questions about it
- Generate images from a text prompt
- Request edits to an uploaded image
- Download generated images
- Attach PDF files and ask questions from their content
- Attach text and code files, including `.txt`, `.md`, `.csv`, `.json`,
  `.js`, `.py`, `.html`, `.css` and `.php`
- Image provider chain: **Gemini Image → Cloudflare FLUX → OVH SDXL**

### Interface

- Clean and compact home screen
- Custom purple–teal Tuktuki AI logo
- Dark and light themes
- Fully responsive layout for mobile, tablet and desktop
- Smooth sidebar animation inspired by modern AI apps
- Chat search, pin, rename and delete
- Professional delete confirmation dialog
- Editable profile name, subtitle and photo
- Fresh new chat on opening, with previous chats kept in history
- Backend status indicator: **Online**, **Waking up** or **Offline**
- Safe-area support for modern mobile screens

### Safety and reliability

- API keys remain on the backend and are never exposed in the browser
- `.env` files are excluded from Git
- Per-IP rate limiting
- Input and file-size validation
- Provider request timeouts
- Friendly user-facing error messages
- Detailed provider errors are kept in server logs only

## Technology

| Area | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js, Express.js |
| AI providers | Google Gemini, Groq, OpenRouter |
| Image providers | Gemini Image, Cloudflare Workers AI, OVH SDXL |
| Web hosting | GitHub Pages |
| Backend hosting | Render |
| Android app | Kotlin, Android WebView |
| Version control | Git and GitHub |

## Project structure

```text
tuktuki-ai/
├── frontend/                 # Main web interface
│   ├── index.html
│   ├── style.css
│   ├── script.js
│   └── logo.webp
├── docs/                     # GitHub Pages copy of the frontend
├── backend/
│   ├── server.js             # Express API
│   ├── knowledge.js          # Tuktuki AI knowledge and persona
│   ├── test/                 # Backend tests
│   ├── package.json
│   └── .env.example
├── scripts/
│   └── sync-frontend-to-docs.js
├── package.json
├── LICENSE
└── README.md
```

The Android Studio project is maintained separately as
`tuktuki-ai-android` and wraps the live responsive web application.

After editing files in `frontend/`, synchronize the GitHub Pages copy:

```powershell
npm run sync-docs
```

## Run locally

### 1. Start the backend

```powershell
cd "E:\Tuktuki-AI Project\tuktuki-ai\backend"
npm install
npm start
```

The backend runs at:

```text
http://localhost:5000
```

### 2. Start the frontend

Open another terminal:

```powershell
cd "E:\Tuktuki-AI Project\tuktuki-ai\frontend"
npx serve .
```

Open:

```text
http://localhost:3000
```

Locally, the frontend connects to `http://localhost:5000`. In production,
it connects to the Render backend.

## Environment variables

Create `backend/.env` from `backend/.env.example` and add your own keys.
Never commit or share the real `.env` file.

| Variable | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Google Gemini API key |
| `GEMINI_MODEL` | No | Main Gemini model |
| `GEMINI_THINKING_LEVEL` | No | Gemini thinking level |
| `FAST_MODEL` | No | Fast model for everyday chat |
| `HELIUM_MODEL` | No | Smart model for hard questions |
| `GROQ_API_KEY` | No | Enables GPT-OSS 120B and Qwen3.8 27B |
| `OPENROUTER_API_KEY` | No | Enables NVIDIA Nemotron |
| `OPENROUTER_MODEL` | No | OpenRouter model ID |
| `CLOUDFLARE_ACCOUNT_ID` | No | Cloudflare Workers AI account ID |
| `CLOUDFLARE_API_TOKEN` | No | Cloudflare Workers AI token |
| `IMAGE_MODEL` | No | Gemini image model |
| `ALLOWED_ORIGIN` | Production | Allowed frontend origin |
| `PORT` | No | Backend port, default `5000` |
| `NODE_ENV` | No | `development` or `production` |

## Free-tier model limits

Tuktuki AI is designed to run within free provider limits:

| Model | Provider | Free limit |
|---|---|---:|
| Flash Lite | Google Gemini | 500/day |
| Helium | Google Gemini | 20/day |
| GPT-OSS 120B | Groq | 100/day |
| Qwen3.8 27B | Groq | 100/day |
| NVIDIA Nemotron | OpenRouter | 50/day shared |

Auto mode falls back to another available provider when one model is busy
or reaches its limit.

## Deployment

- **Frontend:** GitHub Pages serves the `docs/` folder from the `main`
  branch.
- **Backend:** Render runs the Express server from the `backend/` folder.
- **Android:** The APK wraps the live GitHub Pages application.
- **Keep-alive:** UptimeRobot checks the backend `/health` endpoint every
  five minutes to reduce free-server sleeping.

Pushing to the `main` branch updates the live website and triggers a new
backend deployment.

## Build the Android app

Open the separate Android Studio project:

```text
E:\Tuktuki-AI Project\tuktuki-ai-android
```

Build a debug APK from the terminal:

```powershell
cd "E:\Tuktuki-AI Project\tuktuki-ai-android"
.\gradlew assembleDebug
```

The generated APK will be available at:

```text
app\build\outputs\apk\debug\app-debug.apk
```

For public distribution, upload the APK to GitHub Releases and name the
release asset `tuktuki-ai.apk`.

## Tests

```powershell
npm run check
npm test
```

## Creator

Created and maintained by **MD. Sadek Mia**.

- GitHub: [github.com/sadekmiadev](https://github.com/sadekmiadev)
- Email: [sadekmiadev@gmail.com](mailto:sadekmiadev@gmail.com)
- Live project: [Tuktuki AI](https://sadekmiadev.github.io/tuktuki-ai/)

## License

This project is licensed under the MIT License. See [`LICENSE`](LICENSE)
for details.
